// 👤🔐 The account pages against the REAL accounts backend (accounts/, 2026-12-06 security review): this probe
// starts the backend's Node server itself (node accounts/src/node/cli.ts --static <repo> --db :memory:, port
// 4911 or E2E_PORT; development mode, so emails go to its dev outbox), drives the real pages in headless
// Chrome, reads the emailed links from GET /api/account/dev/outbox, and stops the server at the end.
// Flows (a confirmed email address is required - the owner, 2026-12-06): sign up (with a phone number, 2026-12-07) → no session, "📧 Check your
// email" → sign in refused (403 email_not_verified, the page's "Confirm your email address first") → 📧 Send
// the link again (a second email in the outbox) → the outbox link opened: nothing confirmed until "Confirm my
// email" is pressed, and that signs nobody in → sign in works (session cookie HttpOnly, SameSite=Lax, out of
// document.cookie); the used link again (a new-link form that says the same whatever the address, nothing
// sent but to an address waiting); a second user confirmed from another browser; a third never confirmed,
// then "forgot password" - the reset confirms and signs in; sign out → sign in; a wrong password; forgot (the
// same sentence for an unknown email, nothing sent to it) → the reset link from the
// outbox (its code out of the address bar) → a new password → signed in, the other browser's session gone,
// the link only once, the old password refused; change the password (wrong current one, weak, done) - this
// browser kept signed in with a new session token, the other sessions signed out, the old password refused;
// ?next=/.//evil.example stays on the site; the sign-in limit (10 wrong passwords per email from one IP in
// 15 min: the 11th - and then the right password too - "Too many tries"); from Node: a foreign Origin
// refused (403), the API's security headers; 📞 GET /me has the phone, the account page changes it (and a foreign
// Origin can't); no page errors.
// usage: node tests/probe_accounts_e2e.js   (needs `cd accounts && npm ci` once; puppeteer-core from
// tests/node_modules - in a worktree without it, NODE_PATH=<the main checkout>/tests/node_modules)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.E2E_PORT) || 4911; // (this project's ports: 4900-4949)
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the backend ----
let server = null, serverLog = "";
async function startBackend() {
  if (!fs.existsSync(path.join(ACCOUNTS, "node_modules", "hono"))) throw new Error("accounts/node_modules is missing - run `cd accounts && npm ci` first");
  // (a clean environment: development mode, links to this server, the dev outbox - nothing from the shell's own)
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development", CLUB_CREATION: "anyone", NEW_CLUB_RATINGS: "counted" };
  server = spawn(process.execPath, ["src/node/cli.ts", "--port", String(PORT), "--db", ":memory:", "--static", REPO], { cwd: ACCOUNTS, env, stdio: ["ignore", "pipe", "pipe"] });
  server.stdout.on("data", (d) => { serverLog += d; });
  server.stderr.on("data", (d) => { serverLog += d; });
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error("the backend exited:\n" + serverLog);
    try { const r = await fetch(API + "/config"); if (r.ok) return; } catch (e) {}
    await sleep(150);
  }
  throw new Error("the backend didn't start in 20 s:\n" + serverLog);
}
function stopBackend() {
  return new Promise((done) => {
    if (!server || server.exitCode !== null) return done();
    server.once("exit", () => done());
    server.kill("SIGTERM");
    setTimeout(() => { try { server.kill("SIGKILL"); } catch (e) {} done(); }, 3000);
  });
}
// the emails the dev outbox "sent" to an address (newest first)
async function outbox(to) {
  const r = await fetch(API + "/dev/outbox?to=" + encodeURIComponent(to));
  return (await r.json()).messages;
}
async function emailMessage(to, kind, notThis) {
  for (let i = 0; i < 40; i++) {
    const m = (await outbox(to)).find((x) => x.kind === kind && x.link !== notThis);
    if (m) return m;
    await sleep(100);
  }
  throw new Error("no " + kind + " email for " + to);
}
async function emailLink(to, kind, notThis) { return (await emailMessage(to, kind, notThis)).link; }
// sign in from Node (not a browser): the API's own answer
async function apiLogin(email, password) {
  const r = await fetch(API + "/login", { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
  return { status: r.status, body: await r.json(), cookie: r.headers.getSetCookie().some((c) => /^pmc_session=[^;]/.test(c)) };
}

(async () => {
  let browser = null;
  const errors = [], contexts = [];
  try {
    await startBackend();
    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });
    // a page in a fresh browser (its own cookies); other sites answered empty (nothing leaves this machine)
    async function fresh() {
      const ctx = await browser.createBrowserContext();
      contexts.push(ctx);
      const pg = await ctx.newPage();
      pg.on("pageerror", (e) => errors.push(pg.url() + ": " + e.message));
      pg.on("console", (m) => {
        // (a 4xx/5xx the page asked for is the backend answering, not an error in the page)
        if (m.type() === "error" && !/Failed to load resource: the server responded with a status of [45]\d\d/.test(m.text())) errors.push(pg.url() + ": console " + m.text());
      });
      await pg.setRequestInterception(true);
      pg.on("request", (r) => {
        const u = r.url();
        if (!u.startsWith(ORIGIN) && !u.startsWith("data:")) return r.respond({ status: 204, body: "" });
        // (the scoreboard, where signing in lands: a stand-in - the app itself isn't what this probe looks at)
        if (r.isNavigationRequest() && new URL(u).pathname === "/index.html") return r.respond({ status: 200, contentType: "text/html", body: "<!doctype html><title>Scoreboard</title><p id=board>scoreboard</p>" });
        r.continue();
      });
      return pg;
    }
    const go = (pg, p) => pg.goto(p.startsWith("http") ? p : ORIGIN + "/" + p, { waitUntil: "networkidle0" });
    async function type(pg, sel, v) { await pg.$eval(sel, (el) => { el.value = ""; }); await pg.type(sel, v); }
    async function submit(pg, formSel) {
      formSel = formSel || "#form";
      await pg.click(formSel + " button[type=submit]");
      await pg.waitForFunction((s) => document.querySelector(s).getAttribute("aria-busy") !== "true", { timeout: 10000 }, formSel);
      await sleep(60);
    }
    async function submitAway(pg, formSel) {
      await Promise.all([pg.waitForNavigation({ waitUntil: "networkidle0", timeout: 15000 }), pg.click((formSel || "#form") + " button[type=submit]")]);
    }
    const here = (pg) => pg.evaluate(() => location.pathname + location.search);
    const status = (pg, id) => pg.$eval("#" + (id || "status"), (el) => ({ text: el.textContent, cls: el.className }));
    const field = (pg, id) => pg.evaluate((id) => {
      const i = document.getElementById(id), e = document.getElementById(id + "-error");
      return { invalid: i.getAttribute("aria-invalid") === "true", error: e && !e.hidden ? e.textContent : "" };
    }, id);
    const account = (pg) => pg.evaluate(() => ({
      path: location.pathname, name: document.getElementById("userName").textContent, email: document.getElementById("userEmail").textContent,
      badge: document.getElementById("verifiedBadge").textContent, status: document.getElementById("status").textContent
    }));
    async function openAccount(pg) {
      await go(pg, "account");
      await pg.waitForFunction(() => location.pathname !== "/account" || !document.getElementById("who").hidden, { timeout: 8000 }).catch(() => {});
      return here(pg);
    }
    const sessionCookie = async (pg) => (await pg.browserContext().cookies(ORIGIN)).find((c) => c.name === "pmc_session") || null;
    // sign up: no session - the page turns to "check your email"
    async function signUp(pg, name, email, password) {
      await go(pg, "signup");
      if (name) await type(pg, "#name", name);
      await type(pg, "#email", email);
      await type(pg, "#phone", "+1 (555) 010-0000"); // (2026-12-07: required, with the notice above the button)
      await type(pg, "#password", password);
      await submit(pg);
      await pg.waitForSelector("#check:not([hidden])", { timeout: 8000 }).catch(() => {});
    }
    const verifyPage = (pg) => pg.evaluate(() => ({
      addr: location.href, status: document.getElementById("status").textContent, button: !document.getElementById("confirmRow").hidden,
      signIn: !document.getElementById("signInNow").hidden, account: !document.getElementById("toAccount").hidden,
      login: document.getElementById("toLogin").hidden ? "" : document.getElementById("toLogin").textContent, form: !document.getElementById("resendForm").hidden
    }));
    // the "Confirm my email" button pressed, and its answer shown
    async function pressConfirm(pg) {
      await pg.click("#confirmBtn");
      await pg.waitForFunction(() => /confirmed|expired|wrong/.test(document.getElementById("status").textContent) && (!document.getElementById("signInNow").hidden || !document.getElementById("toAccount").hidden || !document.getElementById("toLogin").hidden || !document.getElementById("confirmRow").hidden), { timeout: 8000 }).catch(() => {});
      await sleep(100);
      return verifyPage(pg);
    }
    async function signIn(pg, email, password, page) {
      await go(pg, page || "signin");
      await type(pg, "#email", email);
      await type(pg, "#password", password);
    }

    const LUC = "luc.e2e@example.com", NADIA = "nadia.e2e@example.com";
    const PASS1 = "chalk the cue twice", PASS2 = "eight ball corner pocket", PASS3 = "green felt and rails";
    const NPASS = "blue table chalk dust";

    const PAT = "pat.e2e@example.com", PATPASS = "corner pocket bank shot", PATNEW = "rail first then the eight";

    // ---- sign up → no session → "📧 Check your email" ----
    const a = await fresh();
    await signUp(a, "Luc E2E", LUC, PASS1);
    const chk = await a.evaluate(() => ({ path: location.pathname, h1: document.querySelector("h1").textContent, sentTo: document.getElementById("sentTo").textContent, bold: (document.querySelector("#sentTo strong") || {}).textContent }));
    check("sign up: “📧 Check your email” on the sign-up page - “We sent a link to <the address, in bold>…”", chk.path === "/signup" && chk.h1 === "📧 Check your email" && /^We sent a link to luc\.e2e@example\.com\. Click it to confirm your address, then sign in\.$/.test(chk.sentTo) && chk.bold === LUC, chk);
    const meAfterSignup = await a.evaluate(() => fetch("/api/account/me").then((r) => r.status));
    check("…no session: no pmc_session cookie, GET /me 401", !(await sessionCookie(a)) && meAfterSignup === 401, meAfterSignup);
    const firstMail = await emailMessage(LUC, "verify-email");
    check("the dev outbox has the confirmation email - its link on this server, “If you didn't create this account, ignore this email.”", firstMail.link.startsWith(ORIGIN + "/verify-email?token=") && /If you didn't create this account, ignore this email\./.test(firstMail.text), firstMail.link);

    // ---- sign in before confirming: refused, no session ----
    await signIn(a, LUC, PASS1);
    await submit(a);
    let s = await status(a);
    check("sign in before confirming: “Confirm your email address first - we sent you a link when you signed up.”, Send the link again, still on sign in, no cookie", s.text === "Confirm your email address first - we sent you a link when you signed up." && !(await a.$eval("#unconfirmed", (el) => el.hidden)) && (await here(a)) === "/signin" && !(await sessionCookie(a)), s);
    let api = await apiLogin(LUC, PASS1);
    const apiWrong = await apiLogin(LUC, "not my password at all");
    check("…the API: 403 email_not_verified for the right password (no cookie); a wrong one is still 401 invalid_credentials", api.status === 403 && api.body.error === "email_not_verified" && !api.cookie && apiWrong.status === 401 && apiWrong.body.error === "invalid_credentials", { api, apiWrong });

    // ---- 📧 send the link again ----
    await a.click("#resendBtn");
    await a.waitForFunction(() => /Sent\./.test(document.getElementById("status").textContent), { timeout: 8000 }).catch(() => {});
    const secondLink = await emailLink(LUC, "verify-email", firstMail.link);
    check("Send the link again: “Sent.”, a second confirmation email in the outbox", /Sent\./.test((await status(a)).text) && secondLink !== firstMail.link && (await outbox(LUC)).filter((m) => m.kind === "verify-email").length === 2, secondLink);

    // ---- the outbox link: opening it confirms nothing; the button does - and signs nobody in ----
    const c = await fresh(); // (the mail app's browser)
    const verifyPosts = [];
    c.on("request", (r) => { if (/\/api\/account\/email\/verify$/.test(r.url())) verifyPosts.push(r.method()); });
    await go(c, secondLink);
    await sleep(500);
    let v = await verifyPage(c);
    api = await apiLogin(LUC, PASS1);
    check("the link opened: its code out of the address bar, “Confirm my email” - and nothing confirmed (no POST, sign-in still 403)", !/token/.test(v.addr) && v.button && !v.status && verifyPosts.length === 0 && api.status === 403, { v, verifyPosts, api: api.status });
    v = await pressConfirm(c);
    check("Confirm my email: “Your email address is confirmed. You can sign in now.”, Sign in - that browser not signed in", v.status === "Your email address is confirmed. You can sign in now." && v.signIn && !v.account && verifyPosts.join() === "POST" && !(await sessionCookie(c)), v);

    // ---- sign in works: on to the scoreboard (the owner: "when I am signed in, bring me to the score board") ----
    await signIn(a, LUC, PASS1);
    await submitAway(a);
    check("sign in now works: on to the scoreboard", (await here(a)) === "/index.html", await here(a));
    await openAccount(a);
    let acct = await account(a);
    check("…the account page - name, email, ✓ Confirmed", acct.path === "/account" && acct.name === "Luc E2E" && acct.email === LUC && /✓ Confirmed/.test(acct.badge), acct);
    const cookie = await sessionCookie(a);
    const days = cookie ? (cookie.expires * 1000 - Date.now()) / 86400000 : 0;
    check("the session cookie: pmc_session, HttpOnly, SameSite=Lax, Path=/, ~30 days (no Secure on http://localhost in development)", cookie && cookie.httpOnly && cookie.sameSite === "Lax" && cookie.path === "/" && !cookie.secure && days > 29 && days <= 30, cookie && { httpOnly: cookie.httpOnly, sameSite: cookie.sameSite, path: cookie.path, secure: cookie.secure, days });
    check("…and out of reach of the page's scripts (document.cookie)", !(await a.evaluate(() => document.cookie)).includes("pmc_session"));
    const me = await a.evaluate(() => fetch("/api/account/me").then((r) => r.json()));
    check("GET /me: the user, confirmed - and the phone number given at sign-up, as the backend keeps it", me.user && me.user.email === LUC && me.user.emailVerified === true && me.user.role === "owner" && me.user.phone === "+15550100000", me);
    // 📞 the account page: the number shown; a new one saved through the real backend (Origin-checked, rate-limited)
    const phoneShown = await a.evaluate(() => ({ shown: document.getElementById("userPhone").textContent, title: document.getElementById("phoneTitle").textContent }));
    check("…the account page shows it (+15550100000), “Your phone number” to change it", phoneShown.shown === "+15550100000" && phoneShown.title === "Your phone number", phoneShown);
    await type(a, "#phone", "+44 20 7946 0958");
    await submit(a, "#phoneForm");
    const phoneSaved = await a.evaluate(() => ({ status: document.getElementById("phoneStatus").textContent, shown: document.getElementById("userPhone").textContent }));
    const meAgain = await a.evaluate(() => fetch("/api/account/me").then((r) => r.json()));
    check("…Save the number: “Your phone number is saved.”, the backend has +442079460958", /Your phone number is saved/.test(phoneSaved.status) && phoneSaved.shown === "+442079460958" && meAgain.user.phone === "+442079460958", { phoneSaved, me: meAgain.user });
    const foreignPhone = await fetch(API + "/phone/change", { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/json", Cookie: "pmc_session=" + (await sessionCookie(a)).value }, body: JSON.stringify({ phone: "+1 555 000 0000" }) });
    check("…a phone change from another site: 403 (the Origin check)", foreignPhone.status === 403, foreignPhone.status);

    // ---- the used link again; the new-link form says the same whatever the address ----
    await go(c, secondLink);
    v = await pressConfirm(c);
    check("the same link again (used up): “expired or has already been used”, “Already confirmed? Just sign in.”, a new-link form", /expired or has already been used/.test(v.status) && /Already confirmed\? Just sign in\./.test(v.login) && v.form, v);
    const lucMails = (await outbox(LUC)).length;
    await type(c, "#email", "nobody.e2e@example.com");
    await submit(c, "#resendForm");
    const sayUnknown = (await status(c, "resendStatus")).text;
    await type(c, "#email", LUC);
    await submit(c, "#resendForm");
    const sayConfirmed = (await status(c, "resendStatus")).text;
    await sleep(300);
    check("Send a new link: the same sentence for an unknown address and a confirmed one (“If that address has an account waiting…”)", /^If that address has an account waiting to be confirmed/.test(sayUnknown) && sayUnknown === sayConfirmed, { sayUnknown, sayConfirmed });
    check("…and nothing sent to either", (await outbox("nobody.e2e@example.com")).length === 0 && (await outbox(LUC)).length === lucMails);

    // ---- a second user, confirmed from another browser ----
    const b = await fresh();
    await signUp(b, "", NADIA, NPASS);
    const nadiaLink = await emailLink(NADIA, "verify-email");
    const x = await fresh();
    await go(x, nadiaLink);
    v = await pressConfirm(x);
    check("a second user's link, in another browser: confirmed", /is confirmed/.test(v.status) && v.signIn, v);
    await signIn(b, NADIA, NPASS);
    await submitAway(b);
    await openAccount(b);
    acct = await account(b);
    check("…signs in: the account page says “—” for no name, ✓ Confirmed", acct.path === "/account" && acct.name === "—" && /✓ Confirmed/.test(acct.badge), acct);

    // ---- a third, never confirmed: "forgot password" - the reset proves the address, confirms it, signs in ----
    const pt = await fresh();
    await signUp(pt, "Pat", PAT, PATPASS);
    await go(pt, "forgot-password");
    await type(pt, "#email", PAT);
    await submit(pt);
    const patReset = await emailLink(PAT, "reset-password");
    await go(pt, patReset);
    await type(pt, "#password", PATNEW);
    await submitAway(pt);
    await pt.waitForSelector("#who:not([hidden])", { timeout: 8000 }).catch(() => {});
    acct = await account(pt);
    check("never confirmed, then a password reset from the emailed link: signed in, ✓ Confirmed (the link proves the address)", acct.path === "/account" && acct.email === PAT && /✓ Confirmed/.test(acct.badge) && /new password is saved/.test(acct.status), acct);

    // ---- sign out → sign in ----
    await openAccount(a);
    await Promise.all([a.waitForNavigation({ waitUntil: "networkidle0" }), a.click("#signOutBtn")]);
    s = await status(a);
    check("Sign out: on to sign in - “You've signed out.”, the cookie gone", (await here(a)) === "/signin" && /You've signed out/.test(s.text) && !(await sessionCookie(a)), { at: await here(a), s });
    check("signed out: the account page goes to sign in", (await openAccount(a)) === "/signin");
    await signIn(a, LUC, PASS1);
    await submitAway(a);
    check("sign in: on to the scoreboard", (await here(a)) === "/index.html", await here(a));
    await openAccount(a);
    acct = await account(a);
    check("…signed in there: the account page knows them", acct.path === "/account" && acct.email === LUC, acct);

    // ---- a wrong password ----
    const w = await fresh();
    await signIn(w, LUC, "not my password at all");
    await submit(w);
    s = await status(w);
    const pf = await field(w, "password");
    check("a wrong password (401 invalid_credentials): “don't match”, the password marked, still on sign in", /don't match/.test(s.text) && pf.invalid && (await here(w)) === "/signin", { s, pf });

    // ---- forgot → the outbox link → reset → signed in ----
    const r = await fresh();
    await go(r, "forgot-password");
    await type(r, "#email", "nobody.e2e@example.com");
    await submit(r);
    const unknown = await status(r);
    await r.click("#againBtn");
    await type(r, "#email", LUC.toUpperCase());
    await submit(r);
    const known = await status(r);
    check("forgot: the same sentence for an unknown and a known email (“If an account exists…”)", /If an account exists/.test(known.text) && unknown.text === known.text, { unknown, known });
    await sleep(300);
    check("…nothing sent to the unknown one", (await outbox("nobody.e2e@example.com")).length === 0);
    const resetLink = await emailLink(LUC, "reset-password");
    check("the reset email's link on this server", resetLink.startsWith(ORIGIN + "/reset-password?token="), resetLink);
    await go(r, resetLink);
    check("reset: the code out of the address bar as the page opens", !/token/.test(await r.evaluate(() => location.href)));
    await type(r, "#password", "password1234");
    await submit(r);
    const weakReset = await field(r, "password");
    check("reset, a common password (400 weak_password): under the password - the link still good", weakReset.invalid && /too easy to guess/.test(weakReset.error), weakReset);
    await type(r, "#password", PASS2);
    await submitAway(r);
    await r.waitForSelector("#who:not([hidden])", { timeout: 8000 }).catch(() => {});
    acct = await account(r);
    check("reset: done - signed in on the account page, “Your new password is saved”", acct.path === "/account" && acct.email === LUC && /new password is saved/.test(acct.status), acct);
    check("…the session the other browser had is gone (signed out everywhere)", (await openAccount(a)) === "/signin");
    await go(r, resetLink);
    await type(r, "#password", "another long pass phrase");
    await submit(r);
    s = await status(r);
    check("the reset link a second time: “expired or has already been used”, the form gone", /expired or has already been used/.test(s.text) && (await r.$eval("#form", (f) => f.hidden)), s);
    await signIn(a, LUC, PASS1);
    await submit(a);
    check("the old password refused after the reset", /don't match/.test((await status(a)).text));
    await signIn(a, LUC, PASS2);
    await submitAway(a);
    check("the new one works", (await openAccount(a)) === "/account");

    // ---- change the password: this browser kept (with a new token), every other session signed out ----
    await openAccount(r);
    const before = (await sessionCookie(r)).value;
    await type(r, "#currentPassword", "not my password at all");
    await type(r, "#newPassword", PASS3);
    await submit(r, "#pwForm");
    let cf = await field(r, "currentPassword");
    check("change password, a wrong current one (401 invalid_credentials): “That isn't your current password”", cf.invalid && /isn't your current password/.test(cf.error), cf);
    await type(r, "#currentPassword", PASS2);
    await type(r, "#newPassword", "password1234");
    await submit(r, "#pwForm");
    cf = await field(r, "newPassword");
    check("change password, a common new one (400 weak_password): under the new password", cf.invalid && /too easy to guess/.test(cf.error), cf);
    await type(r, "#newPassword", PASS3);
    await submit(r, "#pwForm");
    s = await status(r, "pwStatus");
    const after = (await sessionCookie(r) || {}).value;
    check("change password: “Your password has been changed”", /Your password has been changed/.test(s.text), s);
    check("…this browser still signed in, with a new session token", after && after !== before && (await openAccount(r)) === "/account", { changed: after !== before });
    check("…the other browser's session signed out", (await openAccount(a)) === "/signin");
    await signIn(a, LUC, PASS2);
    await submit(a);
    check("…the old password refused", /don't match/.test((await status(a)).text));
    await signIn(a, LUC, PASS3);
    await submitAway(a);
    check("…the new one works", (await openAccount(a)) === "/account");

    // ---- ?next= that the browser tidies into another site ----
    const n = await fresh();
    await signIn(n, NADIA, NPASS, "signin?next=%2F.%2F%2Fevil.example%2Fsteal");
    await submitAway(n);
    const landed = await n.evaluate(() => location.origin + location.pathname);
    check("?next=/.//evil.example/steal: signed in, still on this site (the scoreboard)", landed === ORIGIN + "/index.html", landed);
    await signIn(n, NADIA, NPASS, "signin?next=%2Fabout");
    // (signed in already: the form signs in again and goes on)
    await submitAway(n);
    check("?next=/about: on to /about", (await here(n)) === "/about");

    // ---- the sign-in limit: 10 wrong passwords per email from one IP in 15 minutes ----
    const l = await fresh();
    await signIn(l, LUC, "wrong guess number 0");
    const answers = [];
    for (let i = 1; i <= 11; i++) {
      await type(l, "#password", "wrong guess number " + i);
      await submit(l);
      answers.push((await status(l)).text);
    }
    check("10 wrong passwords: “don't match” each time", answers.slice(0, 10).every((t) => /don't match/.test(t)), answers.slice(0, 10));
    check("the 11th: “Too many tries. Please wait 15 minutes”", /Too many tries\. Please wait 15 minutes/.test(answers[10]), answers[10]);
    await type(l, "#password", PASS3);
    await submit(l);
    check("…and the right password too, while it lasts (still on sign in)", /Too many tries/.test((await status(l)).text) && (await here(l)) === "/signin");
    const limited = await fetch(API + "/login", { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify({ email: LUC, password: PASS3 }) });
    const limitedBody = await limited.json();
    check("…the API: 429 rate_limited with retryAfter and a Retry-After header", limited.status === 429 && limitedBody.error === "rate_limited" && limitedBody.retryAfter > 800 && limited.headers.get("retry-after") === String(limitedBody.retryAfter), { status: limited.status, limitedBody });

    // ---- from Node: CSRF and headers ----
    const foreign = await fetch(API + "/logout", { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, body: "{}" });
    check("a POST from another site's Origin: 403 origin_not_allowed", foreign.status === 403 && (await foreign.json()).error === "origin_not_allowed");
    const noOrigin = await fetch(API + "/password/forgot", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: LUC }) });
    check("a POST with no Origin at all: 403", noOrigin.status === 403);
    const cfg = await fetch(API + "/config");
    const h = (k) => cfg.headers.get(k) || "";
    check("API headers: no-store, nosniff, DENY, no-referrer, CSP default-src 'none', CORP same-origin", h("cache-control") === "no-store" && h("x-content-type-options") === "nosniff" && h("x-frame-options") === "DENY" && h("referrer-policy") === "no-referrer" && /default-src 'none'/.test(h("content-security-policy")) && h("cross-origin-resource-policy") === "same-origin", Object.fromEntries(cfg.headers));
    check("no CORS headers (same-origin API)", !h("access-control-allow-origin"));

    check("no page errors", errors.length === 0, errors);
    check("nothing secret in the server's own log but the dev outbox's links (no password typed)", ![PASS1, PASS2, PASS3, NPASS, "wrong guess number"].some((p) => serverLog.includes(p)));
  } catch (e) {
    console.log("FAIL probe crashed: " + (e && e.stack || e));
    if (serverLog) console.log(serverLog.split("\n").slice(-20).join("\n"));
    fails++;
  } finally {
    for (const ctx of contexts) await ctx.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    await stopBackend();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
