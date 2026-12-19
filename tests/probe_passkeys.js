// 🔑 Passkeys, the pages (2026-12-08, the owner: "yes to passkey"), in a real browser against the REAL accounts
// backend: this probe starts its Node server itself (node accounts/src/node/cli.ts --static <repo>, a SQLite file in a
// temp folder, development mode - emails go to the dev outbox, the rpId is localhost) on port 5610 (PASSKEY_PORT; this
// probe's ports: 5600-5649, never 4173/4174), and gives Chrome a virtual authenticator (CDP WebAuthn.enable /
// addVirtualAuthenticator: a platform authenticator with user verification, like Touch ID).
// - account.html: the 🔑 Passkeys card - "No passkeys yet", 🔑 Add a passkey asks for the password (a wrong one said
//   under its field), then the browser makes a discoverable credential for rpId localhost with the account's user
//   handle; the list (the default name, added, not used yet); the address emailed; the same device again refused by
//   the browser and said so; ✏️ Rename;
// - signin.html: the email box is "username webauthn", the browser's passkey offer waits in it (a conditional
//   request); 🔑 Sign in with a passkey stops it and signs in - on to ?next= as a password sign-in; the account
//   page then says when it was last used;
// - 🗑 Remove (asked first): gone, the browser told which passkeys the account still has; signing in with the removed
//   one says so and asks the browser to forget it;
// - a browser without passkeys: no passkey button, no card; nor with a backend whose GET config doesn't say passkeys
//   (the pages pushed before the Worker); French words; no page errors.
// usage: node tests/probe_passkeys.js [screenshot dir]   (needs `cd accounts && npm ci` once; puppeteer-core from
// tests/node_modules - in a worktree without it, NODE_PATH=<the main checkout>/tests/node_modules)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.PASSKEY_PORT) || 5610;
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-passkeys-"));
const OUT = process.argv[2];
const PASSWORD = "a long pass phrase 4 tests";
const EMAIL = "pat.passkey@example.com";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1500) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, step) {
  const end = Date.now() + (ms || 10000);
  let v;
  while (Date.now() < end) {
    try { v = await fn(); } catch (e) { v = null; }
    if (v) return v;
    await sleep(step || 150);
  }
  return v;
}
function portFree(p) {
  return new Promise((ok) => {
    const s = net.createServer();
    s.once("error", () => ok(false));
    s.listen(p, "127.0.0.1", () => s.close(() => ok(true)));
  });
}

// ---- the backend ----
let server = null, serverLog = "";
async function startBackend() {
  if (!fs.existsSync(path.join(ACCOUNTS, "node_modules", "@simplewebauthn"))) throw new Error("accounts/node_modules is missing (or old) - run `cd accounts && npm ci` first");
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development", CLUB_CREATION: "anyone", NEW_CLUB_RATINGS: "counted" };
  server = spawn(process.execPath, ["src/node/cli.ts", "--port", String(PORT), "--db", path.join(TMP, "accounts.sqlite"), "--static", REPO],
    { cwd: ACCOUNTS, env, stdio: ["ignore", "pipe", "pipe"] });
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
async function outbox(to) {
  return (await (await fetch(API + "/dev/outbox?to=" + encodeURIComponent(to))).json()).messages || [];
}
async function signUpConfirmed(email) {
  const post = (p, body) => fetch(API + p, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const s = await post("/signup", { email, phone: "+1 555 010 0000", password: PASSWORD, name: "Pat" });
  if (s.status !== 201) throw new Error("sign-up: " + s.status);
  const m = await until(async () => (await outbox(email)).find((x) => /verify-email/.test(x.link || "")), 5000);
  const v = await post("/email/verify", { token: new URL(m.link).searchParams.get("token") });
  if (v.status !== 200) throw new Error("verify: " + v.status);
  return (await v.json()).user;
}

// what the page asked of the browser: credentials.get's mediation, create calls, the Signal API's calls
// (?nocond=1: a browser without the offer in the email box - only the button - so the virtual authenticator, which
// answers a waiting conditional request by itself as if the passkey were picked, can't answer before the click)
const RECORDER = () => {
  window.__pk = { get: [], create: 0, signals: [] };
  if (!navigator.credentials) return;
  if (/[?&]nocond=1/.test(location.search) && window.PublicKeyCredential) PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(false);
  const c = navigator.credentials, get = c.get.bind(c), create = c.create.bind(c);
  c.get = (o) => { window.__pk.get.push((o && o.mediation) || "modal"); return get(o); };
  c.create = (o) => { window.__pk.create++; return create(o); };
  ["signalUnknownCredential", "signalAllAcceptedCredentials"].forEach((m) => {
    if (window.PublicKeyCredential && typeof PublicKeyCredential[m] === "function") {
      const f = PublicKeyCredential[m].bind(PublicKeyCredential);
      PublicKeyCredential[m] = (a) => { window.__pk.signals.push([m, JSON.parse(JSON.stringify(a))]); return f(a); };
    }
  });
};

(async () => {
  let browser = null;
  const errors = [];
  try {
    if (!(await portFree(PORT))) throw new Error("port " + PORT + " is busy - set PASSKEY_PORT to another in 5600-5649");
    await startBackend();
    const user = await signUpConfirmed(EMAIL);
    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 520, height: 1000 } });
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push("console " + m.text()); });
    await page.evaluateOnNewDocument(RECORDER);
    const cdp = await page.createCDPSession();
    await cdp.send("WebAuthn.enable", { enableUI: false });
    const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true }
    });
    const shot = async (name) => { if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await page.screenshot({ path: path.join(OUT, name + ".png"), fullPage: true }); } };
    const text = (sel) => page.$eval(sel, (e) => e.textContent.trim()).catch(() => null);
    const visible = (sel) => page.$eval(sel, (e) => !e.closest("[hidden]") && e.getClientRects().length > 0).catch(() => false);

    // ---- sign in with the password, on to the account page ----
    await page.goto(ORIGIN + "/signin.html?next=" + encodeURIComponent("/account.html"), { waitUntil: "networkidle0" });
    check("signin: the email box offers passkeys (autocomplete \"username webauthn\")", (await page.$eval("#email", (e) => e.getAttribute("autocomplete"))) === "username webauthn");
    check("signin: 🔑 Sign in with a passkey is shown", await visible("#passkeyBtn") && /Sign in with a passkey/.test(await text("#passkeyBtn")));
    const firstGets = await until(() => page.evaluate(() => window.__pk.get.slice()).then((g) => g.length ? g : null), 5000);
    check("signin: the browser's passkey offer waits in the email box (a conditional request)", Array.isArray(firstGets) && firstGets[0] === "conditional", firstGets);
    await page.type("#email", EMAIL);
    await page.type("#password", PASSWORD);
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }), page.click("#form button[type=submit]")]);
    check("the password still signs in (on to ?next=: the account page)", new URL(page.url()).pathname === "/account.html", page.url());

    // ---- account: the card ----
    await until(() => visible("#passkeyCard"), 5000);
    check("account: the 🔑 Passkeys card, \"No passkeys yet\", 🔑 Add a passkey", await visible("#passkeyCard") && await visible("#passkeyNone") && await visible("#passkeyAddBtn"));
    await shot("1-account-empty");
    await page.click("#passkeyAddBtn");
    check("Add a passkey asks for the password first", await visible("#pkPassword") && !(await visible("#passkeyAddBtn")));
    await page.type("#pkPassword", "not my password at all");
    await page.click("#passkeyForm button[type=submit]");
    const wrong = await until(() => visible("#pkPassword-error").then((v) => v && text("#pkPassword-error")), 5000);
    check("...a wrong one is said under its field (\"" + wrong + "\"), nothing made", /current password/.test(wrong || "") && (await page.evaluate(() => window.__pk.create)) === 0, wrong);
    await page.$eval("#pkPassword", (e) => { e.value = ""; });
    await page.type("#pkPassword", PASSWORD);
    await page.click("#passkeyForm button[type=submit]");
    const added = await until(() => page.$$eval("#passkeyList li", (l) => l.length === 1 && l[0].innerText), 10000);
    const addStatus = await text("#passkeyStatus");
    check("...the right one: the browser makes the passkey, the list shows it (\"" + (added || "").replace(/\n/g, " / ") + "\")",
      !!added && /Passkey/.test(added) && /Added /.test(added) && /Not used yet/.test(added) && /Passkey added/.test(addStatus || ""), { added, addStatus });
    check("...the password form closed, cleared", !(await visible("#passkeyForm")) && (await page.$eval("#pkPassword", (e) => e.value)) === "");
    const creds = (await cdp.send("WebAuthn.getCredentials", { authenticatorId })).credentials;
    const handle = Buffer.from(user.id, "utf8").toString("base64");
    check("the authenticator holds one discoverable credential for rpId localhost, with the account's user handle",
      creds.length === 1 && creds[0].isResidentCredential === true && creds[0].rpId === "localhost" && creds[0].userHandle === handle, creds.map((c) => ({ rpId: c.rpId, rk: c.isResidentCredential, userHandle: c.userHandle })));
    const mail = await until(async () => (await outbox(EMAIL)).find((m) => m.kind === "passkey-added"), 5000);
    check("the address is emailed: a passkey was added (a link to the account page, no token)", !!mail && /\/account#passkeys$/.test(mail.link) && !/token=/.test(mail.link), mail && mail.link);
    await shot("2-account-one");

    // the same device again: the browser refuses (excludeCredentials) and the page says so
    await page.click("#passkeyAddBtn");
    await page.type("#pkPassword", PASSWORD);
    await page.click("#passkeyForm button[type=submit]");
    const dup = await until(() => text("#passkeyStatus").then((t) => /already has a passkey/.test(t || "") && t), 10000);
    check("the same device again: \"" + dup + "\" - still one passkey", !!dup && (await page.$$eval("#passkeyList li", (l) => l.length)) === 1 && (await cdp.send("WebAuthn.getCredentials", { authenticatorId })).credentials.length === 1, dup);
    await page.click("#passkeyCancel");

    // ✏️ rename
    await page.click("#passkeyList li .pk-actions button");
    await page.$eval("#passkeyList li input", (e) => { e.value = ""; });
    await page.type("#passkeyList li input", "  My   Mac ");
    await page.click("#passkeyList li button[type=submit]");
    const renamed = await until(() => text("#passkeyList li .pk-name").then((t) => /My Mac/.test(t || "") && t), 5000);
    check("✏️ Rename: \"" + renamed + "\" (tidied by the backend)", renamed === "🔑 My Mac", renamed);

    // ---- sign out, then the passkey offered in the email box: picked (the virtual authenticator picks it) ----
    // (the virtual authenticator held back meanwhile: it would pick the passkey offered on the sign-in page by itself)
    await cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled: false });
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }), page.click("#signOutBtn")]);
    await sleep(500);
    check("signed out: on to sign in, \"You've signed out\"", new URL(page.url()).pathname === "/signin.html" && /signed out/.test((await text("#status")) || ""), page.url());
    await page.goto("about:blank");
    await cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled: true });
    await Promise.all([
      page.waitForNavigation({ waitUntil: "networkidle0", timeout: 15000 }),
      page.goto(ORIGIN + "/signin.html?next=" + encodeURIComponent("/account.html"))
    ]);
    let me = await page.evaluate(() => fetch("/api/account/me").then((r) => r.json()));
    check("the passkey offered in the email box, picked: signed in with no click, on to ?next= (" + new URL(page.url()).pathname + ")",
      new URL(page.url()).pathname === "/account.html" && me.user && me.user.email === EMAIL, { url: page.url(), me });

    // ---- 🔑 Sign in with a passkey: the button (a browser without the offer in the email box) ----
    await page.evaluate(() => fetch("/api/account/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }));
    await page.goto(ORIGIN + "/signin.html?nocond=1&next=" + encodeURIComponent("/account.html#passkeys"), { waitUntil: "networkidle0" });
    check("...without it: the button alone, nothing asked of the browser yet", await visible("#passkeyBtn") && (await page.evaluate(() => window.__pk.get.length)) === 0);
    await shot("3-signin");
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0", timeout: 15000 }), page.click("#passkeyBtn")]);
    me = await page.evaluate(() => fetch("/api/account/me").then((r) => r.json()));
    check("🔑 Sign in with a passkey: signed in, on to ?next= (" + new URL(page.url()).pathname + ")", new URL(page.url()).pathname === "/account.html" && me.user && me.user.email === EMAIL, { url: page.url(), me });
    const lastUsed = await until(() => text("#passkeyList li .pk-meta").then((t) => /Last used/.test(t || "") && t), 5000);
    check("the account page says when it was last used (\"" + lastUsed + "\")", !!lastUsed, lastUsed);
    const accepted = await until(() => page.evaluate(() => window.__pk.signals.filter((s) => s[0] === "signalAllAcceptedCredentials").pop() || null), 3000);
    const credId = Buffer.from(creds[0].credentialId, "base64").toString("base64url");
    check("...and tells the browser which passkeys the account has (signalAllAcceptedCredentials)",
      !!accepted && accepted[1].rpId === "localhost" && accepted[1].userId === Buffer.from(user.id, "utf8").toString("base64url") && JSON.stringify(accepted[1].allAcceptedCredentialIds) === JSON.stringify([credId]), accepted);

    // ---- 🗑 remove (asked first) ----
    await page.click("#passkeyList li .pk-actions button.danger");
    const ask = await text("#passkeyList li .pk-confirm p");
    check("🗑 Remove asks first (\"" + ask + "\")", /Remove this passkey\?/.test(ask || ""), ask);
    await page.click("#passkeyList li .pk-confirm button.danger");
    const gone = await until(() => visible("#passkeyNone").then((v) => v && text("#passkeyStatus")), 5000);
    check("...removed: \"No passkeys yet\" again (\"" + gone + "\")", /Passkey removed/.test(gone || "") && (await page.$$eval("#passkeyList li", (l) => l.length)) === 0, gone);
    const after = await until(() => page.evaluate(() => { const s = window.__pk.signals.filter((x) => x[0] === "signalAllAcceptedCredentials"); return s.length && s[s.length - 1][1].allAcceptedCredentialIds.length === 0 ? s.length : null; }), 3000);
    check("...and the browser is told the account has none now", !!after);
    await shot("4-account-removed");

    // the removed passkey (still on the device, if the browser kept it) - "isn't on your account any more"
    if ((await cdp.send("WebAuthn.getCredentials", { authenticatorId })).credentials.length === 0) {
      await cdp.send("WebAuthn.addCredential", { authenticatorId, credential: creds[0] });
    }
    await page.evaluate(() => fetch("/api/account/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }));
    await page.goto(ORIGIN + "/signin.html?nocond=1", { waitUntil: "networkidle0" });
    await page.click("#passkeyBtn");
    const unknown = await until(() => text("#status").then((t) => /isn't on your account/.test(t || "") && t), 10000);
    check("signing in with the removed passkey says so (\"" + unknown + "\"), no session", !!unknown && (await page.evaluate(() => fetch("/api/account/me").then((r) => r.status))) === 401, unknown);
    const forget = await page.evaluate(() => window.__pk.signals.filter((s) => s[0] === "signalUnknownCredential"));
    check("...and asks the browser to forget it (signalUnknownCredential)", forget.length === 1 && forget[0][1].rpId === "localhost" && forget[0][1].credentialId === credId, forget);
    check("...the button works again (one request of the browser: no retry loop)", !(await page.$eval("#passkeyBtn", (b) => b.disabled)) && (await page.evaluate(() => window.__pk.get.length)) === 1);
    await shot("5-signin-unknown");

    // ---- French ----
    await page.goto(ORIGIN + "/signin.html?lang=french", { waitUntil: "networkidle0" });
    const fr = await until(() => text("#passkeyBtn").then((t) => /clé d'accès/.test(t || "") && t), 5000);
    check("French: \"" + fr + "\"", !!fr, fr);

    // ---- a browser without passkeys ----
    const old = await ctx.newPage();
    old.on("pageerror", (e) => errors.push("no-webauthn: " + e.message));
    await old.evaluateOnNewDocument(() => { delete window.PublicKeyCredential; });
    await old.goto(ORIGIN + "/signin.html?next=" + encodeURIComponent("/account.html"), { waitUntil: "networkidle0" });
    check("no passkeys in the browser: no passkey button on sign-in", await old.$eval("#passkeyRow", (e) => e.hidden));
    await old.type("#email", EMAIL);
    await old.type("#password", PASSWORD);
    await Promise.all([old.waitForNavigation({ waitUntil: "networkidle0" }), old.click("#form button[type=submit]")]);
    await until(() => old.$eval("#who", (e) => !e.hidden), 5000);
    await sleep(300);
    check("...and no Passkeys card on the account page (the account has none)", await old.$eval("#passkeyCard", (e) => e.hidden));

    // ---- the pages out before the Worker: a backend whose GET config doesn't say passkeys ----
    const early = await ctx.newPage();
    early.on("pageerror", (e) => errors.push("early: " + e.message));
    await early.evaluateOnNewDocument(RECORDER);
    await early.setRequestInterception(true);
    early.on("request", (r) => {
      if (/\/api\/account\/config$/.test(r.url())) return r.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ minPasswordLength: 10, maxPasswordLength: 1024, turnstileSiteKey: null }) });
      if (/\/api\/account\/passkeys/.test(r.url())) early.__asked = true;
      r.continue();
    });
    await early.goto(ORIGIN + "/signin.html", { waitUntil: "networkidle0" });
    await sleep(300);
    check("a backend without passkeys (the pages out before the Worker): no passkey button, nothing asked of it or of the browser",
      (await early.$eval("#passkeyRow", (e) => e.hidden)) && !early.__asked && (await early.evaluate(() => window.__pk.get.length)) === 0);
    await early.goto(ORIGIN + "/account.html", { waitUntil: "networkidle0" });
    await until(() => early.$eval("#who", (e) => !e.hidden), 5000);
    await sleep(300);
    check("...and no Passkeys card on the account page", (await early.$eval("#passkeyCard", (e) => e.hidden)) && !early.__asked);

    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    console.log("FAIL the probe stopped: " + (e && e.stack || e));
    fails++;
  } finally {
    if (browser) await browser.close();
    await stopBackend();
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
    console.log(fails ? fails + " FAILED" : "all passed");
    process.exit(fails ? 1 : 0);
  }
})();
