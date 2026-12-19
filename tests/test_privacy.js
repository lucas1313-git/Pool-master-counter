// Privacy pieces without a screen:
// - the camera keeps nothing about who anyone is (2026-12-10: player recognition removed - it kept
//   appearance samples, forgotten after 90 days): the relay neither stores nor forwards a sample or a
//   name (an enroll-add / player_up from a camera reaches no listener, and nothing is written in its
//   home folder), and the camera page has no sample store;
// - the Challonge proxy (challonge-proxy/worker.js) forwards only the five calls the app makes:
//   create a tournament, start/close it, add players, read its matches, report a match - anything
//   else (listing tournaments, deleting one, reading players, /me) is 404.
// usage: node tests/test_privacy.js
const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.join(__dirname, "..");
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 600) : "")); if (!ok) fails++; }

(async () => {
  // ---- the camera keeps nothing about who anyone is ----
  // (the relay with a fake WebSocket and its own HOME: a camera and a listener, the camera sending
  // version 1's sample and name messages - none of them reaches the listener, nothing lands on disk)
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-relay-home-"));
  const realHome = process.env.HOME;
  process.env.HOME = home;
  delete require.cache[require.resolve(path.join(ROOT, "server", "camera-relay.js"))];
  const relay = require(path.join(ROOT, "server", "camera-relay.js"));
  class FakeSocket {
    constructor() { this.readyState = 1; this.sent = []; this.handlers = {}; }
    on(ev, fn) { this.handlers[ev] = fn; }
    send(t) { this.sent.push(JSON.parse(t)); }
    say(m) { this.handlers.message(JSON.stringify(m)); }
  }
  let connect = null;
  function FakeWS() {}
  FakeWS.OPEN = 1;
  FakeWS.Server = function () { this.on = (ev, fn) => { if (ev === "connection") connect = fn; }; };
  relay.createCameraRelay(FakeWS).attachToServer({});
  const cam = new FakeSocket(), board = new FakeSocket();
  connect(cam); connect(board);
  cam.say({ type: "hello", role: "camera" });
  board.say({ type: "hello", role: "listener" });
  const before = board.sent.length;
  cam.say({ type: "enroll-add", player_name: "Ann", descriptor: [1, 2, 3], info: { kind: "identify", at: Date.now() } });
  cam.say({ type: "enroll-save", player_name: "Ann", descriptors: [[1, 2, 3]] });
  cam.say({ type: "player_up", player_name: "Ann", confidence: 0.9, certainty: 0.9, ts: Date.now() });
  cam.say({ type: "player-states", states: { Ann: "recognized" } });
  cam.say({ type: "candidate", player_name: "Ann", closestName: "Ann", stance: "bent", angle: 50 });
  board.say({ type: "enroll-get" });
  const got = board.sent.slice(before);
  // (the camera's status: its codes and the calibration's time it's about, nothing else)
  const beforeStatus = board.sent.length;
  cam.say({ type: "camera-status", status: { link: "connected", models: "ready", camera: "active", view: "moved", viewFor: 1797000000000, player_name: "Ann" } });
  cam.say({ type: "camera-status", status: { link: "connected", view: "sideways", viewFor: "Ann" } });
  const statuses = board.sent.slice(beforeStatus).map((m) => m.status);
  const files = fs.readdirSync(home);
  process.env.HOME = realHome;
  fs.rmSync(home, { recursive: true, force: true });
  check("the relay keeps and forwards no samples or names: only the nameless candidate reaches the board, nothing written in its home folder",
    typeof relay.expireStaleSamples === "undefined" && got.length === 1 && got[0].type === "candidate" && !/Ann/.test(JSON.stringify(got)) && files.length === 0, { got, files });
  check("...the camera's status: its codes and the calibration's time (\"moved\" said once per calibration), anything else dropped",
    statuses.length === 2 && JSON.stringify(statuses[0]) === JSON.stringify({ link: "connected", models: "ready", camera: "active", view: "moved", viewFor: 1797000000000 }) &&
    statuses[1].view === "ok" && statuses[1].viewFor === 0 && !/Ann/.test(JSON.stringify(statuses)), statuses);
  const html = fs.readFileSync(path.join(ROOT, "camera.html"), "utf8");
  check("the camera page has no sample store (no enrollments, descriptors or appearance samples)",
    !/pmc-camera-local-enrollments|enroll-add|cameraEnrollments|SAMPLE_KEEP_DAYS|regionHistogram|descriptors/.test(html));

  // ---- the Challonge proxy ----
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-proxy-"));
  const copy = path.join(tmp, "worker.mjs");
  fs.copyFileSync(path.join(ROOT, "challonge-proxy", "worker.js"), copy);
  const worker = (await import("file://" + copy)).default;
  const forwarded = [];
  globalThis.fetch = async (url, init) => { forwarded.push(init.method + " " + new URL(url).pathname); return new Response("{}", { status: 200, headers: { "content-type": "application/json" } }); };
  const call = async (m, p) => (await worker.fetch(new Request("https://proxy.example" + p, { method: m, body: m === "GET" || m === "OPTIONS" ? undefined : "{}" }))).status;
  const used = [["POST", "/v2.1/tournaments.json"], ["PUT", "/v2.1/tournaments/abc123/change_state.json"], ["POST", "/v2.1/tournaments/abc123/participants/bulk_add.json"],
    ["GET", "/v2.1/tournaments/abc123/matches.json?page=2&per_page=100"], ["PUT", "/v2.1/tournaments/abc123/matches/9988.json"]];
  const other = [["GET", "/v2.1/tournaments.json"], ["DELETE", "/v2.1/tournaments/abc123.json"], ["GET", "/v2.1/tournaments/abc123/participants.json"], ["GET", "/v2.1/me.json"],
    ["PUT", "/v2.1/tournaments/abc123.json"], ["POST", "/v2.1/tournaments/abc123/matches/9988/attachments.json"], ["GET", "/v1/tournaments.json"]];
  const usedStatus = [];
  for (const [m, p] of used) usedStatus.push(await call(m, p));
  const otherStatus = [];
  for (const [m, p] of other) otherStatus.push(await call(m, p));
  check("the Challonge proxy forwards the app's five calls", usedStatus.every((s) => s === 200) && forwarded.length === 5, { usedStatus, forwarded });
  check("...and nothing else (404, never forwarded): list or delete tournaments, read players, /me, edit a tournament, attachments, v1", otherStatus.every((s) => s === 404) && forwarded.length === 5, { otherStatus, forwarded });

  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + (e && e.stack)); process.exit(1); });
