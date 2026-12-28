// 🤖 AI take (Publish Daily Report): with no key the button asks for one; a key that isn't sk-ant- is
// refused; with a key, Claude's take on the night streams in and is kept for that day (reopening it is
// free); Copy/Share hand it on with a heading; a bad key, an API error and a refusal each say so; the
// key never goes in a backup (the takes do). api.anthropic.com is answered here, never really called.
// ✏️ The take kept in a box to edit (2026-12-21, the owner: "i need to be able to edit the AI commentary and add it to
// the sms or email"): an edit kept for the day, "✏️ edited", 📋 Copy going by it; 📎 Add it to the report's email and
// text - off at first (the 👁 preview's 📧 · 📱 · 📤 message without it), on: the edited take after the report, kept.
// 🌱 Coach (2026-12-28, the owner: "celebrate the winners but also look back in history and cheer the improvements made
// by the losers"): the players' own past nights go along with it (two earlier nights, Sam 0-9 against Alex), the other
// tones without them.
// 📜 The prompt (2026-12-28, the owner: "add a input field with the already filled prompt for AI, so I can tune it up and
// save it for future use"): the tone's prompt filled in, a change tried before it's kept (what 🤖 Write sends,
// "📜 your prompt"), 💾 kept per tone over a reload, ↺ the app's back only once saved, in a backup.
// 📜 Your own tones (the owner, the same day: "when I write a new prompt, I would like to add it to the list of prompts
// with a custom title the title should add to itself [title] by Luc Martin"): the box's words, changed, kept under
// a title - "Friendly coach by Luc Martin" in the Tone list (no account here: the name typed once), picked; Claude
// gets its words (and the players' history, as 🌱 Coach - ticked off, not); kept over a reload; 🗑, a second tap.
// usage: node tests/probe_ai_take.js http://localhost:4337/
const puppeteer = require("puppeteer-core");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const BASE = process.argv[2];
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined ? "  " + JSON.stringify(extra).slice(0, 400) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = "sk-ant-test-1234567890abcd";
const TAKE = "Alex carried the night 🎱 and Sam kept it close.\n\nTwo racks to one, and the ratings moved with it.";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
function sse(text, stopReason) {
  const events = [
    ["message_start", { type: "message_start", message: { id: "msg_test", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 900, output_tokens: 1 } } }],
    ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }]
  ];
  // (in a few pieces, as it streams)
  for (let i = 0; i < text.length; i += 20) events.push(["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: text.slice(i, i + 20) } }]);
  events.push(["content_block_stop", { type: "content_block_stop", index: 0 }]);
  events.push(["message_delta", { type: "message_delta", delta: { stop_reason: stopReason || "end_turn", stop_sequence: null }, usage: { output_tokens: 120 } }]);
  events.push(["message_stop", { type: "message_stop" }]);
  return events.map(([name, data]) => "event: " + name + "\ndata: " + JSON.stringify(data) + "\n\n").join("");
}

(async () => {
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1280, height: 900 } });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.dismiss().catch(() => {}));
  await page.evaluateOnNewDocument(() => {
    window.__copied = [];
    try { Object.defineProperty(navigator, "clipboard", { value: { writeText: (t) => { window.__copied.push(t); return Promise.resolve(); } } }); } catch (e) {}
    const orig = URL.createObjectURL;
    URL.createObjectURL = function (blob) { if (blob && blob.type === "application/json") blob.text().then((t) => { window.__lastExport = t; }); return orig.call(URL, blob); };
    HTMLAnchorElement.prototype.click = function () {}; // (no real downloads)
  });
  // Anthropic's API, answered here: what to answer next, and every request it got
  let mode = "ok";
  const calls = [];
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const url = req.url();
    if (!url.startsWith("https://api.anthropic.com/")) return req.continue();
    if (req.method() === "OPTIONS") return req.respond({ status: 204, headers: CORS, body: "" });
    calls.push({ url, headers: req.headers(), body: JSON.parse(req.postData() || "{}") });
    if (mode === "badKey") return req.respond({ status: 401, headers: Object.assign({ "content-type": "application/json" }, CORS), body: JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }) });
    if (mode === "noCredit") return req.respond({ status: 400, headers: Object.assign({ "content-type": "application/json" }, CORS), body: JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } }) });
    if (mode === "refusal") return req.respond({ status: 200, headers: Object.assign({ "content-type": "text/event-stream" }, CORS), body: sse("", "refusal") });
    return req.respond({ status: 200, headers: Object.assign({ "content-type": "text/event-stream" }, CORS), body: sse(TAKE) });
  });

  await page.goto(BASE + "manifest.json");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1"); localStorage.setItem("poolMasterCounter.migratedFromRepo.v1", "1"); });
  // (🌱 two earlier nights, 20 and 10 days back: Alex beat Sam 5-0, then 4-0)
  const PAST = await page.evaluate(() => {
    const out = {}, now = new Date();
    const dayOf = (ago) => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
    const add = (name, ts, won, opp) => {
      const log = (out[name] = out[name] || { name, sessions: [] });
      const day = dayOf(Math.round((now - ts) / 86400000));
      let s = log.sessions.find((x) => x.date === day);
      if (!s) log.sessions.push((s = { date: day, wins: 0, gamesWon: [], opponents: [], games: [] }));
      s.games.push({ ts: new Date(ts).toISOString(), gameType: "8ball", gameLabel: "8-Ball", target: 1, unit: "rack", result: won ? "won" : "lost", winnerNames: [won ? name : opp], opponentNames: [opp], teammateNames: [], isTeam: false });
      if (won) s.wins += 1;
    };
    [[20, 5], [10, 4]].forEach(([ago, racks]) => {
      for (let i = 0; i < racks; i++) {
        const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago, 20, 0).getTime() + i * 600000;
        add("Alex", t, true, "Sam");
        add("Sam", t, false, "Alex");
      }
    });
    localStorage.setItem("poolMasterCounter.playerStats.v1", JSON.stringify(out));
    return { first: dayOf(20) };
  });
  await page.goto(BASE, { waitUntil: "networkidle2" });
  await sleep(800);
  // a short night: Alex 2, Sam 1
  await page.evaluate(async () => {
    for (const n of ["Alex", "Sam"]) {
      const input = document.getElementById("new-player-name"), btn = document.getElementById("btn-add-player");
      input.value = n; input.dispatchEvent(new Event("input", { bubbles: true })); btn.disabled = false; btn.click();
      await new Promise((r) => setTimeout(r, 250));
    }
    document.querySelectorAll("#roster-list li.roster-row .btn-playing:not(.is-on)").forEach((b) => b.click());
  });
  await sleep(500);
  const win = async (name) => {
    await page.evaluate((n) => { const el = [...document.querySelectorAll(".player-panel")].find((c) => c.querySelector(".player-name").textContent.trim().startsWith(n)); [...el.querySelectorAll("button")].find((b) => b.textContent.trim() === "+").click(); }, name);
    await sleep(900);
    await page.evaluate(() => { for (let i = 0; i < 4; i++) { const b = [...document.querySelectorAll("button")].find((x) => x.offsetParent && /^(Next game|Continue|OK|Close|Got it|Start next game|Done)/i.test(x.textContent.trim()) && x.closest("[class*='overlay'],[class*='modal'],[role='dialog']")); if (b) b.click(); } });
    await sleep(500);
  };
  await win("Alex"); await win("Sam"); await win("Alex");

  // ☰ Menu › 📝 Day report › Today's report
  const openPanel = async () => {
    await page.click("#btn-quick-settings"); await page.click("#btn-board-menu");
    await sleep(250);
    await page.evaluate(() => [...document.querySelectorAll("#board-menu-list .board-menu-row")].find((x) => x.dataset.menuKey === "menu.dayReport").click());
    await sleep(250);
    await page.evaluate(() => [...document.querySelectorAll("#board-menu-list .board-menu-row")].find((x) => x.dataset.menuKey === "menu.todaysReport").click());
    await sleep(600);
  };
  const box = () => page.evaluate(() => ({
    button: document.getElementById("btn-ai-take").textContent,
    buttonDisabled: document.getElementById("btn-ai-take").disabled,
    keyBoxShown: !document.getElementById("ai-take-key").classList.contains("hidden"),
    keyError: document.getElementById("ai-take-key-error").classList.contains("hidden") ? "" : document.getElementById("ai-take-key-error").textContent,
    resultShown: !document.getElementById("ai-take-result").classList.contains("hidden"),
    status: document.getElementById("ai-take-status").textContent,
    statusError: document.getElementById("ai-take-status").classList.contains("is-error"),
    // (the take shown: in its ✏️ box once written, the plain view while it's written)
    text: document.getElementById("ai-take-edit").classList.contains("hidden") ? document.getElementById("ai-take-text").textContent : document.getElementById("ai-take-edit").value,
    actionsShown: !document.getElementById("ai-take-actions").classList.contains("hidden")
  }));
  const waitFor = async (fn, ms = 8000) => { for (let t = 0; t < ms; t += 200) { const b = await box(); if (fn(b)) return b; await sleep(200); } return box(); };
  await openPanel();
  await sleep(400);
  let b = await box();
  check("Publish Daily Report has the 🤖 AI take, nothing written yet", b.button === "🤖 Write an AI take" && !b.resultShown && !b.keyBoxShown, b);

  // no key yet: it asks for one, and nothing is sent
  await page.click("#btn-ai-take");
  await sleep(300);
  b = await box();
  check("with no key, the button opens the key box (nothing sent)", b.keyBoxShown && calls.length === 0, { b, calls: calls.length });
  await page.type("#ai-take-key-input", "hello there");
  await page.click("#btn-ai-take-key-save");
  await sleep(200);
  b = await box();
  check("a key that isn't sk-ant-… is refused", b.keyBoxShown && /sk-ant-/.test(b.keyError) && !(await page.evaluate(() => localStorage.getItem("poolMasterCounter.anthropicApiKey.v1"))), b);
  await page.evaluate(() => { document.getElementById("ai-take-key-input").value = ""; });
  await page.type("#ai-take-key-input", KEY);
  await page.click("#btn-ai-take-key-save");
  await sleep(300);
  b = await box();
  check("a real-looking key is saved on the device, the box closes", !b.keyBoxShown && (await page.evaluate(() => localStorage.getItem("poolMasterCounter.anthropicApiKey.v1"))) === KEY, b);

  // write one
  await page.click("#btn-ai-take");
  b = await waitFor((x) => x.actionsShown);
  check("the take is written and shown, with Copy and Share", b.text === TAKE && b.actionsShown && /Written/.test(b.status) && /Sportswriter/.test(b.status) && !b.statusError, b);
  check("...and the button now offers a new one", b.button === "🤖 Write a new AI take" && !b.buttonDisabled, b.button);
  const call = calls[0] || { headers: {}, body: {} };
  const user = ((call.body.messages || [])[0] || {}).content || "";
  // (the SDK, 1.x, sends an API key as a bearer token)
  const sentKey = call.headers["x-api-key"] || (call.headers.authorization || "").replace(/^Bearer /, "");
  check("one request, to Claude Opus 5.5 with the saved key, straight from the browser", calls.length === 1 && call.body.model === "claude-opus-5-5" && sentKey === KEY && call.headers["anthropic-dangerous-direct-browser-access"] === "true" && call.body.stream === true, { n: calls.length, model: call.body.model, stream: call.body.stream, sentKey });
  check("...a declined request falls back on its own (fallbacks: default), medium effort", call.body.fallbacks === "default" && /server-side-fallback-2026-07-01/.test(call.headers["anthropic-beta"] || "") && call.body.output_config && call.body.output_config.effort === "medium", { fallbacks: call.body.fallbacks, beta: call.headers["anthropic-beta"], oc: call.body.output_config });
  check("...the night as Claude reads it: both players, every game, the tone, the language", /Alex: 2 won, 1 lost, rating/.test(user) && /Sam: 1 won, 2 lost, rating/.test(user) && (user.match(/ beat /g) || []).length === 3 && /local sports columnist/.test(call.body.system || "") && /Write the take in English\.$/.test(user), user);
  check("...and the scoring rules: team games are the team's, Rotating Teams the exception", /whole team wins or loses together/.test(call.body.system || "") && /Rotating Teams/.test(call.body.system || ""), (call.body.system || "").slice(0, 80));
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.aiTakes.v1") || "{}"));
  const savedDays = Object.keys(saved);
  check("the take is kept for that day", savedDays.length === 1 && saved[savedDays[0]].text === TAKE && saved[savedDays[0]].tone === "sportswriter", saved);

  // copy / share
  await page.click("#btn-ai-take-copy");
  await sleep(200);
  const copied = await page.evaluate(() => window.__copied.slice(-1)[0] || "");
  check("📋 Copy gives the take with a dated heading", /^🤖 AI take, \w+day, /.test(copied) && copied.endsWith(TAKE), copied);
  const shared = await page.evaluate(async () => { let got = null; navigator.share = (d) => { got = d; return Promise.resolve(); }; document.getElementById("btn-ai-take-share").click(); await new Promise((r) => setTimeout(r, 100)); return got; });
  check("📤 Share hands the same text to the share sheet", shared && shared.text === copied, shared);

  // reopening: shown from what was kept, nothing sent
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(900);
  await openPanel();
  await sleep(400);
  b = await box();
  check("after a reload the day's take is still there, for free", b.text === TAKE && b.actionsShown && calls.length === 1, { b, calls: calls.length });

  // ✏️ edited: kept for the day, said so, 📋 Copy by it
  const look = () => page.evaluate(() => ({ editShown: !document.getElementById("ai-take-edit").classList.contains("hidden"), note: document.getElementById("ai-take-edit-note").classList.contains("hidden") ? "" : document.getElementById("ai-take-edit-note").textContent,
    inReportShown: !document.getElementById("ai-take-in-report").classList.contains("hidden"), inReport: document.getElementById("ai-take-in-report-checkbox").checked, inReportWords: document.getElementById("ai-take-in-report").textContent.replace(/\s+/g, " ").trim() }));
  let l = await look();
  check("✏️ the take in a box to edit: “" + l.note + "”; 📎 “Add it to the report's email and text” there, off", l.editShown && l.note === "✏️ Edit it as you like - it's kept for this day." && l.inReportShown && !l.inReport && /📎 Add it to the report's email and text/.test(l.inReportWords) && /not in 🏛 Email the Club/.test(l.inReportWords), l);
  const EDITED = TAKE + "\n\nSee you all Thursday!";
  await page.click("#ai-take-edit");
  await page.keyboard.press("End");
  await page.evaluate(() => { const t = document.getElementById("ai-take-edit"); t.setSelectionRange(t.value.length, t.value.length); });
  await page.keyboard.type("\n\nSee you all Thursday!");
  await sleep(300);
  const keptEdit = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem("poolMasterCounter.aiTakes.v1") || "{}"))[0]);
  b = await box();
  check("...an edit is kept for the day as it's typed, “✏️ edited” in its line", keptEdit && keptEdit.text === EDITED && keptEdit.edited === true && /✏️ edited/.test(b.status), { keptEdit, status: b.status });
  await page.click("#btn-ai-take-copy");
  await sleep(200);
  check("...📋 Copy gives the take as edited", (await page.evaluate(() => window.__copied.slice(-1)[0] || "")).endsWith(EDITED));
  // 📎 in the report's email and text: the 👁 preview's 📧 · 📱 · 📤 message
  const sendText = async () => page.evaluate(() => { document.getElementById("btn-day-report-preview-send").click(); return document.getElementById("day-report-preview-text").textContent; });
  let msg = await sendText();
  check("...📎 off: the report's email and text without it", !msg.includes("See you all Thursday") && !/🤖 AI take/.test(msg), msg.slice(-200));
  await page.click("#ai-take-in-report-checkbox");
  await sleep(300);
  msg = await sendText();
  check("...📎 on: the edited take after the report, with its heading", /\n\n🤖 AI take, \w+day, [^\n]+\n/.test(msg) && msg.endsWith(EDITED) && msg.indexOf("🤖 AI take") > msg.indexOf("POOL MASTER COUNTER"), msg.slice(-260));
  check("...kept on this device", (await page.evaluate(() => localStorage.getItem("poolMasterCounter.aiTakeInReport.v1"))) === "1");
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(900);
  await openPanel();
  await sleep(400);
  l = await look();
  b = await box();
  check("...after a reload: the edited take in its box, 📎 still ticked", b.text === EDITED && l.inReport, { text: b.text, l });

  // trash talk
  await page.select("#ai-take-tone-select", "banter");
  await page.click("#btn-ai-take");
  b = await waitFor((x) => x.actionsShown && calls.length === 2);
  const user2 = ((calls[1] || { body: {} }).body.messages || [{}])[0].content || "";
  const system2 = (calls[1] || { body: {} }).body.system || "";
  check("😏 Trash talk asks for a roast (about the pool only), and the tone is remembered", /roasts everyone/.test(system2) && /pool only/.test(system2) && !/local sports columnist/.test(system2) && /Trash talk/.test(b.status) && (await page.evaluate(() => localStorage.getItem("poolMasterCounter.aiTakeTone.v1"))) === "banter", { status: b.status });

  check("...📰 and 😏 go without the players' past", !/history before this night/.test(user) && !/history before this night/.test(user2));

  // 🌱 Coach: the winner celebrated, the others' progress cheered - with each player's past nights to find it in
  const toneNames = await page.evaluate(() => [...document.querySelectorAll("#ai-take-tone-select option")].map((o) => o.textContent));
  check("the tones: " + toneNames.join(" · "), toneNames.join("|") === "📰 Sportswriter|🌱 Coach|😏 Trash talk", toneNames);
  await page.select("#ai-take-tone-select", "coach");
  await page.click("#btn-ai-take");
  b = await waitFor((x) => x.actionsShown && calls.length === 3);
  const user3 = ((calls[2] || { body: {} }).body.messages || [{}])[0].content || "";
  const system3 = (calls[2] || { body: {} }).body.system || "";
  const past = user3.split("Each player's history before this night")[1] || "";
  const samLine = (past.match(/\n- Sam: [^\n]*/) || [""])[0];
  const alexLine = (past.match(/\n- Alex: [^\n]*/) || [""])[0];
  check("🌱 Coach asks to celebrate the winners and cheer the others' progress, from their history", /encouraging coach/.test(system3) && /Celebrate the night's winners first/.test(system3) && /look back through their history, given with the night's results, and cheer the real progress/.test(system3) && /no pity and no empty praise/.test(system3), system3.slice(-900));
  check("...each player's past goes with it - Sam: " + samLine.trim(), samLine.includes("Sam: 2 nights before this one, the first on " + PAST.first) && samLine.includes("on all of them 0-9 (0%)") && samLine.includes("this night 1-2 (33%)") && samLine.includes("most games won in a night before: 0 (this night: 1)") && samLine.includes("against Alex: this night 1-2, before 0-9 (a first win over Alex)"), past);
  check("...and Alex: " + alexLine.trim(), alexLine.includes("on all of them 9-0 (100%)") && alexLine.includes("this night 2-1 (67%)") && alexLine.includes("against Sam: this night 2-1, before 9-0") && !alexLine.includes("first win"), alexLine);
  check("...the tone in the prompt, the history with the night, the language at its end", !/Each player's history/.test(system3) && !/encouraging coach/.test(user3) && /Write the take in English\.$/.test(user3));
  const kept3 = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem("poolMasterCounter.aiTakes.v1") || "{}"))[0]);
  check("...“🌱 Coach” in its line, kept with the take, the tone remembered", /🌱 Coach/.test(b.status) && kept3 && kept3.tone === "coach" && (await page.evaluate(() => localStorage.getItem("poolMasterCounter.aiTakeTone.v1"))) === "coach", { status: b.status, tone: kept3 && kept3.tone });
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(900);
  await openPanel();
  await sleep(400);
  check("...still 🌱 Coach after a reload", (await page.evaluate(() => document.getElementById("ai-take-tone-select").value)) === "coach" && /🌱 Coach/.test((await box()).status));

  // 📜 the prompt: filled in for the chosen tone, tried before it's kept, 💾 kept per tone, ↺ the app's back
  const pr = () => page.evaluate(() => ({ shown: !document.getElementById("ai-take-prompt").classList.contains("hidden"), expanded: document.getElementById("btn-ai-take-prompt").getAttribute("aria-expanded"),
    intro: document.getElementById("ai-take-prompt-intro").textContent, value: document.getElementById("ai-take-prompt-input").value, state: document.getElementById("ai-take-prompt-state").textContent,
    saveOff: document.getElementById("btn-ai-take-prompt-save").disabled, resetOff: document.getElementById("btn-ai-take-prompt-reset").disabled, kept: localStorage.getItem("poolMasterCounter.aiTakePrompts.v1") }));
  check("📜 Prompt is shut at first", !(await pr()).shown);
  await page.click("#btn-ai-take-prompt");
  await sleep(200);
  let q = await pr();
  check("...open: 🌱 Coach's prompt filled in, as Claude got it - “" + q.state + "”", q.shown && q.expanded === "true" && q.value === system3 && /🌱 Coach/.test(q.intro) && q.state === "The app's own prompt for 🌱 Coach." && q.saveOff && q.resetOff && q.kept === null, q);
  const TUNE = "\nKeep it under 100 words, and end with a toast to everyone.";
  await page.evaluate(() => { const t = document.getElementById("ai-take-prompt-input"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); });
  await page.keyboard.type(TUNE);
  await sleep(200);
  q = await pr();
  check("...tuned: “" + q.state + "”, nothing kept yet", q.value === system3 + TUNE && /^Not saved yet/.test(q.state) && !q.saveOff && !q.resetOff && q.kept === null, q);
  await page.click("#btn-ai-take");
  b = await waitFor((x) => x.actionsShown && calls.length === 4);
  check("...🤖 Write sends the box's words as they are, the night's results the same; its line says “📜 your prompt”", (calls[3] || { body: {} }).body.system === system3 + TUNE && calls[3].body.messages[0].content === user3 && /🌱 Coach · 📜 your prompt/.test(b.status), { status: b.status, system: ((calls[3] || { body: {} }).body.system || "").slice(-120) });
  // (another tone: its own prompt; back: the change still there)
  await page.select("#ai-take-tone-select", "sportswriter");
  await sleep(200);
  q = await pr();
  check("...📰 Sportswriter's own prompt in the box", /local sports columnist/.test(q.value) && !q.value.includes(TUNE) && q.state === "The app's own prompt for 📰 Sportswriter.", q.state);
  await page.select("#ai-take-tone-select", "coach");
  await sleep(200);
  q = await pr();
  check("...back to 🌱 Coach: the change still in the box, still not saved", q.value === system3 + TUNE && /^Not saved yet/.test(q.state), q.state);
  await page.click("#btn-ai-take-prompt-save");
  await sleep(300);
  q = await pr();
  const toast = await page.evaluate(() => (document.querySelector(".toast, #toast") || {}).textContent || "");
  check("...💾 Save keeps it for 🌱 Coach: “" + q.state + "”", JSON.parse(q.kept || "{}").coach === system3 + TUNE && Object.keys(JSON.parse(q.kept || "{}")).length === 1 && q.state === "📜 Your own prompt for 🌱 Coach, saved on this device (and in its backups)." && q.saveOff && !q.resetOff, { q, toast });
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(900);
  await openPanel();
  await sleep(400);
  await page.click("#btn-ai-take-prompt");
  await sleep(200);
  q = await pr();
  check("...after a reload: the kept prompt in the box", q.value === system3 + TUNE && /^📜 Your own prompt/.test(q.state), q.state);
  await page.click("#btn-ai-take");
  b = await waitFor((x) => x.actionsShown && calls.length === 5);
  check("...and 🤖 Write sends it", (calls[4] || { body: {} }).body.system === system3 + TUNE);
  // ↺ the app's back in the box - kept only once saved
  await page.click("#btn-ai-take-prompt-reset");
  await sleep(200);
  q = await pr();
  check("...↺ the app's prompt back in the box, the kept one not lost yet", q.value === system3 && /^Not saved yet/.test(q.state) && JSON.parse(q.kept || "{}").coach === system3 + TUNE, q.state);
  await page.click("#btn-ai-take-prompt-save");
  await sleep(300);
  q = await pr();
  check("...saved: back to the app's own (nothing kept)", q.kept === null && q.state === "The app's own prompt for 🌱 Coach." && q.resetOff, q);
  // (tuned and kept again, for the backup below)
  await page.evaluate(() => { const t = document.getElementById("ai-take-prompt-input"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); });
  await page.keyboard.type(TUNE);
  await page.click("#btn-ai-take-prompt-save");
  await sleep(200);

  // 📜 the box's words kept as a tone of their own, "[title] by [name]"
  const nt = () => page.evaluate(() => ({ preview: document.getElementById("ai-take-new-tone-preview").textContent, addOff: document.getElementById("btn-ai-take-new-tone").disabled,
    authorShown: !document.getElementById("ai-take-new-tone-author").classList.contains("hidden"), history: document.getElementById("ai-take-tone-history").checked,
    tone: document.getElementById("ai-take-tone-select").value, options: [...document.querySelectorAll("#ai-take-tone-select option")].map((o) => (o.parentElement.tagName === "OPTGROUP" ? o.parentElement.label + " › " : "") + o.textContent),
    removeShown: !document.getElementById("btn-ai-take-tone-remove").classList.contains("hidden"), removeText: document.getElementById("btn-ai-take-tone-remove").textContent,
    resetShown: !document.getElementById("btn-ai-take-prompt-reset").classList.contains("hidden"), state: document.getElementById("ai-take-prompt-state").textContent,
    value: document.getElementById("ai-take-prompt-input").value, kept: JSON.parse(localStorage.getItem("poolMasterCounter.aiTakeOwnTones.v1") || "[]"), author: localStorage.getItem("poolMasterCounter.aiTakeAuthor.v1") }));
  let t = await nt();
  check("＋ a new tone: no title yet - nothing to add; no account here - a box for the name; 📈 ticked (🌱 Coach's)", t.addOff && t.authorShown && t.history && !t.preview && t.tone === "coach", t);
  const CHAMP = "\nCall everyone champ.";
  await page.evaluate(() => { const x = document.getElementById("ai-take-prompt-input"); x.focus(); x.setSelectionRange(x.value.length, x.value.length); });
  await page.keyboard.type(CHAMP);
  await page.type("#ai-take-new-tone-title", "Friendly coach");
  await page.type("#ai-take-new-tone-author", "Luc Martin");
  await sleep(200);
  t = await nt();
  check("...titled: “" + t.preview + "”, 📈 still ticked", t.preview === "In the Tone list: Friendly coach by Luc Martin" && !t.addOff && t.history, t);
  await page.click("#btn-ai-take-new-tone");
  await sleep(300);
  t = await nt();
  const own = t.kept[0] || {};
  check("...＋ Add: in the Tone list - " + t.options.slice(-1)[0] + " - and picked", t.options.join("|") === "📰 Sportswriter|🌱 Coach|😏 Trash talk|📜 Your tones › Friendly coach by Luc Martin" && /^own-/.test(t.tone) && t.tone === own.id, t.options);
  check("...kept: its words (the box's, changed), by Luc Martin, with the history, made from 🌱 Coach; the name kept for next time", t.kept.length === 1 && own.title === "Friendly coach" && own.by === "Luc Martin" && own.prompt === system3 + TUNE + CHAMP && own.history === true && own.from === "coach" && t.author === "Luc Martin", own);
  check("...its box: its words - “" + t.state + "”; no ↺, a 🗑", t.value === system3 + TUNE + CHAMP && t.state === "📜 Your own tone, Friendly coach by Luc Martin - saved on this device (and in its backups)." && !t.resetShown && t.removeShown, t);
  const coachBox = await page.evaluate(() => { const sel = document.getElementById("ai-take-tone-select"); sel.value = "coach"; sel.dispatchEvent(new Event("change")); const v = document.getElementById("ai-take-prompt-input").value; sel.value = document.querySelector("#ai-take-tone-select optgroup option").value; sel.dispatchEvent(new Event("change")); return v; });
  check("...🌱 Coach keeps what it had (the change went to the new tone)", coachBox === system3 + TUNE);
  await page.click("#btn-ai-take");
  b = await waitFor((x) => x.actionsShown && calls.length === 6);
  const call6 = calls[5] || { body: {} }, user6 = ((call6.body.messages || [])[0] || {}).content || "";
  check("🤖 Write with it: Claude gets its words and the players' history; its line says “Friendly coach by Luc Martin”", call6.body.system === system3 + TUNE + CHAMP && /Each player's history before this night/.test(user6) && /· Friendly coach by Luc Martin/.test(b.status), { status: b.status });
  const kept6 = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem("poolMasterCounter.aiTakes.v1") || "{}"))[0]);
  check("...the take kept with its tone and its name", kept6 && /^own-/.test(kept6.tone) && kept6.toneName === "Friendly coach by Luc Martin", kept6);
  await page.click("#ai-take-tone-history");
  await sleep(200);
  await page.click("#btn-ai-take");
  b = await waitFor((x) => x.actionsShown && calls.length === 7);
  check("...📈 unticked: kept with the tone, the history not sent", (await nt()).kept[0].history === false && !/Each player's history/.test((((calls[6] || { body: {} }).body.messages || [])[0] || {}).content || ""));
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(900);
  await openPanel();
  await sleep(400);
  await page.evaluate(() => { const k = document.getElementById("ai-take-prompt"); if (k.classList.contains("hidden")) document.getElementById("btn-ai-take-prompt").click(); });
  await sleep(200);
  t = await nt();
  check("...after a reload: still in the list, still picked", t.tone === own.id && t.options.includes("📜 Your tones › Friendly coach by Luc Martin") && t.value === system3 + TUNE + CHAMP, t);
  await page.click("#btn-ai-take-tone-remove");
  await sleep(200);
  t = await nt();
  check("🗑 Remove this tone: “" + t.removeText + "” first, nothing gone yet", /Sure\?/.test(t.removeText) && t.kept.length === 1, t);
  await page.click("#btn-ai-take-tone-remove");
  await sleep(300);
  t = await nt();
  check("...again: gone from the list and the device - back to 🌱 Coach, the tone it was made from", t.kept.length === 0 && t.tone === "coach" && !t.options.some((o) => /Friendly/.test(o)) && t.value === system3 + TUNE, t);

  // errors
  mode = "noCredit";
  await page.click("#btn-ai-take");
  b = await waitFor((x) => x.statusError);
  check("an API error says what Claude said (no credit), the kept take stays", b.statusError && /^Claude said: Your credit balance is too low/.test(b.status) && b.text === TAKE && !b.buttonDisabled, b);
  mode = "refusal";
  await page.click("#btn-ai-take");
  b = await waitFor((x) => x.statusError && /declined/.test(x.status));
  check("a refusal says Claude declined, the kept take stays", /declined/.test(b.status) && b.text === TAKE, b);
  mode = "badKey";
  await page.click("#btn-ai-take");
  b = await waitFor((x) => x.statusError && /key/.test(x.status));
  check("a key Anthropic turns down: says so and opens the key box", /That key didn't work/.test(b.status) && b.keyBoxShown, b);
  const keyHint = await page.evaluate(() => document.getElementById("ai-take-key-saved").textContent);
  check("...which shows the saved key only in part", keyHint.includes("sk-ant-tes") && keyHint.includes("abcd") && !keyHint.includes(KEY), keyHint);

  // a backup: the takes go, the key never does
  await page.evaluate(() => { window.__lastExport = null; const p = document.getElementById("backup-panel"); if (p.classList.contains("collapsed")) document.getElementById("btn-toggle-backup-panel").click(); });
  await sleep(300);
  await page.click("#btn-backup-now");
  await sleep(300);
  await page.click("#btn-confirm-modal-ok");
  await sleep(300);
  await page.evaluate(() => { const x = document.getElementById("btn-bk-to-drive-folder") || document.getElementById("btn-bk-to-downloads"); if (x) x.click(); });
  let raw = null;
  for (let i = 0; i < 30 && !raw; i++) { await sleep(200); raw = await page.evaluate(() => window.__lastExport); }
  const settings = raw ? (JSON.parse(raw).settings || {}) : {};
  check("a backup has the takes, the tone and 📜 the prompt kept, never the key", !!raw && !raw.includes(KEY) && !raw.includes("anthropicApiKey") && !!settings["poolMasterCounter.aiTakes.v1"] && settings["poolMasterCounter.aiTakeTone.v1"] === "coach" && settings["poolMasterCounter.aiTakeAuthor.v1"] === "Luc Martin" && JSON.parse(settings["poolMasterCounter.aiTakePrompts.v1"] || "{}").coach === system3 + TUNE, { got: !!raw, keys: Object.keys(settings).filter((k) => /ai|nthropic/i.test(k)) });

  // remove the key
  await page.evaluate(() => { const k = document.getElementById("ai-take-key"); if (k.classList.contains("hidden")) document.getElementById("btn-ai-take-key").click(); });
  await sleep(200);
  await page.click("#btn-ai-take-key-remove");
  await sleep(200);
  check("Remove key takes it off the device", (await page.evaluate(() => localStorage.getItem("poolMasterCounter.anthropicApiKey.v1"))) === null && !(await box()).keyBoxShown);
  check("no page errors", errors.length === 0, errors);
  console.log(fails ? "AI_TAKE_FAIL (" + fails + ")" : "AI_TAKE_OK");
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
