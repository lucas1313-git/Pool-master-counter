// A second, independent WebSocket relay for the camera feature -
// deliberately NOT folded into relay.js's existing "hello" handler.
// That handler hardcodes its role as a binary
// (`ws.role = msg.role === "host" ? "host" : "guest"`), so a third role
// added there would silently fall through to "guest" - inflating the
// Group Session host's own guest-count display and handing a camera
// connection full game-state snapshots it has no use for. Running on its
// own path ("/ws-camera") with its own tiny role model keeps the two
// features from ever being able to confuse one another, at the cost of
// one extra WebSocket.Server sharing the same underlying http(s) server.
//
// Built with { noServer: true } rather than { server: httpServer, path } -
// ws's own auto-attached "upgrade" listener aborts (HTTP 400) any request
// whose path doesn't match its own, which would otherwise race relay.js's
// listener on the same httpServer and kill /ws-camera connections before
// this server's handleUpgrade ever runs. The caller instead registers one
// shared "upgrade" listener that dispatches by path.
//
// Like relay.js, this takes WebSocket as a parameter rather than
// require()-ing it directly - see deps.js's own comment on why (esbuild's
// bundling for the standalone build needs the actual require() call to
// live inside server/, not here).
//
// The camera doesn't say who anyone is (2026-12-10, the owner: "the player
// recognition is not accurate enough for being used. remove what is
// related to player recognition"): no names cross this relay any more -
// player_up, the roster, turn_confirmed, expected-shooter, the number
// pad's enroll-press/-undo and the enrollment samples (this relay's own
// ~/.pool-master-counter/camera-enrollments.json, left where it is on a
// computer that had one) went with it. Messages of those types are
// dropped like any other unknown one.
//
// Protocol:
//   { type: "hello", role: "camera" | "listener" }
//   camera -> relay -> broadcast to every "listener":
//     { type: "candidate", stance, angle, cue, shootingVia, rawPoseConfidence,
//       keypointConfFloor, tooFarFromRail } - live "what the camera sees":
//       someone upright or bent over at the table, a cue over it, nobody -
//       sent every frame (not just on change)
//   Ball tracking (Straight Pool - camera.html counts balls on the
//   calibrated table between shots):
//     { type: "ball_pocketed", count, scratch, objectRemaining, ts }
//       (camera -> relay -> every "listener"; scratch:true means the cue
//       ball is gone, count is then 0)
//     { type: "ball_rerack", count, objectRemaining, ts } and
//     { type: "ball_reappeared", count, objectRemaining, ts }
//       (camera -> listeners; informational, never a credit)
//     { type: "ball_feedback", kind: "false_positive" | "missed", delta, ts }
//       (listener -> relay -> every "camera"; a keypad correction right
//       after, or in place of, an automatic credit)
//   Capture settings (the tablet's Visual Scoring > Capture Settings):
//     { type: "camera-settings", settings: { key: value, ... } }
//       (listener -> cameras; camera.html applies and saves them)
//     { type: "camera-settings-request" } (listener -> cameras)
//     { type: "camera-settings-state", settings: {...} }
//       (camera -> listeners; what the camera is actually using)
//     { type: "camera-status", status: { link, models, camera, view: "ok" | "moved", viewFor } }
//       (camera -> listeners; its status lights, as codes; viewFor: the
//       table calibration's time - the board says "moved" once per calibration)
//     { type: "camera-presence", cameras: N }
//       (relay -> listeners; on a listener's hello, and whenever a
//       camera connects or drops)
//   Cue stick over the table (camera.html's cue tracking):
//     { type: "cue_event", event: "detected" | "gone" | "fewer", lengthIn?, count? (sticks over the table), ts }
//       (camera -> listeners; drives the tablet's Cue debug mode log/voice)
//   Shots and framing, for the recording page (camera -> listeners): see
//   docs/camera-protocol.md - fields copied by name below.
//   Remote calibration (listener drives camera.html's manual-tap table
//   calibration without touching the camera device itself):
//     { type: "remote-calib-start" } (listener -> relay -> every "camera")
//     { type: "remote-calib-cancel" } (listener -> relay -> every "camera")
//     { type: "remote-calib-tap", fx, fy } (listener -> relay -> every "camera") -
//       fx/fy are 0-1 fractions of the streamed frame image
//     { type: "calib-frame", dataUrl, step, done, failed } (camera -> relay
//       -> every "listener") - one downsampled JPEG still per tap, not a
//       live video stream
//   Remote camera (lens) selection - independent of remote calibration,
//   so a wide-angle lens (say) can be picked before framing/calibrating:
//     { type: "remote-camera-list-request" } (listener -> relay -> every "camera")
//     { type: "remote-camera-list", devices: [{deviceId, label}], currentDeviceId }
//       (also sent unasked whenever the camera starts - the tablet's
//       Visual Scoring > Select Camera > Camera picker shows it)
//       (camera -> relay -> every "listener")
//     { type: "remote-camera-select", deviceId } (listener -> relay -> every "camera")
//   Remote viewer (a THIRD role, "viewer" - see createCameraRelay's own
//   comment): a camera.html?viewer=1 instance forwards every click/change/
//   canvas-tap it isn't handling locally by element id; the real camera
//   executes it on its own identical DOM, so none of this needs per-
//   feature camera-side logic, just the passthrough below:
//     { type: "hello", role: "viewer" }
//     { type: "viewer-click", id } (viewer -> relay -> every "camera")
//     { type: "viewer-change", id, value, checked } (viewer -> relay -> every
//       "camera") - checked is only meaningful (and only sent) for a
//       checkbox; a checkbox's .value is always the fixed string "on"
//       regardless of its checked state, so that alone can't drive one
//     { type: "viewer-canvas-tap", fx, fy } (viewer -> relay -> every "camera")
//     { type: "viewer-frame", dataUrl, elements } (camera -> relay -> every
//       "viewer") - a composited still plus a snapshot of status
//       text/classes to mirror, sent on a fixed interval while any viewer
//       is connected
//     { type: "hello-viewer-connected" } / { type: "hello-viewer-disconnected" }
//       (relay -> every "camera") - told once when the first viewer joins
//       / the last one leaves, so a camera only streams while watched
//
// No auth, LAN-only, same trust model as relay.js.

// Builds the relay's state and message handling ONCE, independent of any
// particular http(s).Server - attachToServer(httpServer) can then be
// called more than once (e.g. the standalone build's plain-HTTP server
// for the tablet's own ws:// connection, and a second, HTTPS-only server
// for camera.html's wss:// connection - a secure context is required for
// getUserMedia, so that side can never just reuse the plain HTTP one).
// Without this split, each attachCameraRelay() call would create its own
// disconnected listenerSockets/cameraSockets, and a camera on the HTTPS
// server could never reach a tablet listening on the HTTP one.
function createCameraRelay(WebSocket) {
  var listenerSockets = new Set();
  var cameraSockets = new Set();
  // A THIRD role, distinct from "listener" - a listener gets the normal
  // candidate/shot/ball broadcasts meant for the scoreboard during real
  // play; a viewer is a full remote-control instance of camera.html
  // itself (camera.html?viewer=1), forwarding
  // clicks/changes to the real camera and receiving its own
  // "viewer-frame" stream back. Kept separate so a viewer connecting or
  // disconnecting doesn't affect (or get affected by) the scoreboard's
  // own listener connection, and so cameras only pay the cost of
  // streaming viewer-frame while someone's actually watching.
  var viewerSockets = new Set();

  function send(ws, msg) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  function broadcastToListeners(msg) {
    listenerSockets.forEach(function (ws) {
      send(ws, msg);
    });
  }

  function broadcastToCameras(msg) {
    cameraSockets.forEach(function (ws) {
      send(ws, msg);
    });
  }

  function broadcastToViewers(msg) {
    viewerSockets.forEach(function (ws) {
      send(ws, msg);
    });
  }

  function attachToServer(httpServer) {
    var wss = new WebSocket.Server({ noServer: true });

    wss.on("connection", function (ws) {
      ws.role = null;

      ws.on("message", function (raw) {
        var msg;
        try {
          msg = JSON.parse(raw);
        } catch (e) {
          return;
        }

        if (msg.type === "hello") {
          ws.role = msg.role === "camera" ? "camera" : msg.role === "listener" ? "listener" : msg.role === "viewer" ? "viewer" : null;
          if (ws.role === "listener") {
            listenerSockets.add(ws);
            // How many camera phones are connected right now - the
            // tablet's camera status lights start from this.
            send(ws, { type: "camera-presence", cameras: cameraSockets.size });
          }
          if (ws.role === "camera") {
            cameraSockets.add(ws);
            broadcastToListeners({ type: "camera-presence", cameras: cameraSockets.size });
            // A camera connecting (or reconnecting) AFTER a viewer is
            // already watching previously never learned that - the
            // viewer-connected notice only fired at the moment the
            // viewer *count* went 0->1, which this camera could easily
            // have missed (a phone reconnect, or the viewer simply
            // opening first). Tell this one camera directly instead of
            // only ever broadcasting on the viewer's own arrival.
            if (viewerSockets.size > 0) send(ws, { type: "hello-viewer-connected" });
          }
          if (ws.role === "viewer") {
            var wasEmpty = viewerSockets.size === 0;
            viewerSockets.add(ws);
            if (wasEmpty) broadcastToCameras({ type: "hello-viewer-connected" });
          }
          return;
        }

        // Ball tracking (Straight Pool) - the camera's between-shots
        // inventory changes. Fields copied explicitly.
        if (msg.type === "ball_pocketed" && ws.role === "camera") {
          broadcastToListeners({ type: "ball_pocketed", count: msg.count, scratch: !!msg.scratch, objectRemaining: msg.objectRemaining, ts: msg.ts });
          return;
        }
        if ((msg.type === "ball_rerack" || msg.type === "ball_reappeared") && ws.role === "camera") {
          broadcastToListeners({ type: msg.type, count: msg.count, objectRemaining: msg.objectRemaining, ts: msg.ts });
          return;
        }
        // Shots (for the recording's 🎯 Auto cue): begin / end / watch, the
        // times as "ms ago" (no clock to agree on). Fields copied explicitly.
        if (msg.type === "shot" && ws.role === "camera") {
          var ago = function (v) { return typeof v === "number" && isFinite(v) && v >= 0 ? Math.min(v, 600000) : null; };
          var phase = msg.phase === "begin" || msg.phase === "end" || msg.phase === "watch" ? msg.phase : null;
          if (!phase) return;
          broadcastToListeners({ type: "shot", phase: phase, shot: !!msg.shot, moved: typeof msg.moved === "number" ? msg.moved : null, aiming: !!msg.aiming, ok: msg.ok !== false, why: typeof msg.why === "string" ? msg.why.slice(0, 80) : null, busy: !!msg.busy,
            beganAgo: ago(msg.beganAgo), aimAgo: ago(msg.aimAgo), endAgo: ago(msg.endAgo),
            pocketAgo: Array.isArray(msg.pocketAgo) ? msg.pocketAgo.slice(0, 40).map(ago).filter(function (v) { return v !== null; }) : [], ts: msg.ts });
          return;
        }
        // Where the table and the shooter are (the recording's 🎥 Follow the shooter): boxes
        // [left, top, right, bottom] as fractions of the camera's picture. Fields copied explicitly.
        if (msg.type === "framing" && ws.role === "camera") {
          var box = function (b) { return Array.isArray(b) && b.length === 4 && b.every(function (v) { return typeof v === "number" && isFinite(v) && v >= 0 && v <= 1; }) ? b.slice() : null; };
          broadcastToListeners({ type: "framing", table: box(msg.table), shooter: box(msg.shooter), aiming: !!msg.aiming, camera: typeof msg.camera === "string" ? msg.camera.slice(0, 120) : "",
            aspect: typeof msg.aspect === "number" && isFinite(msg.aspect) && msg.aspect > 0 ? msg.aspect : null, ts: msg.ts });
          return;
        }

        // Cue stick over the table: came out over the cloth ("detected"),
        // put away ("gone"), one of several put away ("fewer").
        if (msg.type === "cue_event" && ws.role === "camera") {
          broadcastToListeners({ type: "cue_event", event: msg.event, lengthIn: msg.lengthIn, count: msg.count, ts: msg.ts });
          return;
        }

        // Live "what does the camera see" - lets a listener (the tablet)
        // show it without waiting for a shot. No names (2026-12-10).
        if (msg.type === "candidate" && ws.role === "camera") {
          broadcastToListeners({
            type: "candidate",
            stance: msg.stance,
            angle: msg.angle,
            cue: !!msg.cue,
            shootingVia: msg.shootingVia === "cue" || msg.shootingVia === "cue-hidden" ? msg.shootingVia : null,
            rawPoseConfidence: msg.rawPoseConfidence,
            keypointConfFloor: msg.keypointConfFloor,
            tooFarFromRail: msg.tooFarFromRail
          });
          return;
        }

        // Capture settings, both ways: the tablet's Visual Scoring section
        // changes them (camera-settings, listener -> cameras) and asks what
        // they are (camera-settings-request); the camera reports what it's
        // actually using (camera-settings-state, camera -> listeners), on
        // connect and after every change.
        if (msg.type === "camera-settings" && ws.role === "listener" && msg.settings && typeof msg.settings === "object") {
          broadcastToCameras({ type: "camera-settings", settings: msg.settings });
          return;
        }
        if (msg.type === "camera-settings-request" && ws.role === "listener") {
          broadcastToCameras({ type: "camera-settings-request" });
          return;
        }
        if (msg.type === "camera-settings-state" && ws.role === "camera" && msg.settings && typeof msg.settings === "object") {
          broadcastToListeners({ type: "camera-settings-state", settings: msg.settings });
          return;
        }
        // The camera's three status lights (connection, models, camera),
        // as codes - the tablet shows the same lights in Visual Scoring.
        if (msg.type === "camera-status" && ws.role === "camera" && msg.status && typeof msg.status === "object") {
          broadcastToListeners({ type: "camera-status", status: { link: msg.status.link, models: msg.status.models, camera: msg.status.camera, view: msg.status.view === "moved" ? "moved" : "ok", viewFor: typeof msg.status.viewFor === "number" && isFinite(msg.status.viewFor) ? msg.status.viewFor : 0 } });
          return;
        }

        // Keypad correction after (or instead of) an automatic ball credit
        // - the camera adjusts how patient it is before the next credit.
        if (msg.type === "ball_feedback" && ws.role === "listener" && (msg.kind === "false_positive" || msg.kind === "missed")) {
          broadcastToCameras({ type: "ball_feedback", kind: msg.kind, delta: msg.delta, ts: msg.ts });
          return;
        }

        // Remote calibration: lets the listener (the scoreboard device)
        // drive camera.html's manual table-calibration flow without
        // anyone touching the camera device itself - built specifically
        // because getUserMedia and the calibration canvas both only
        // exist on the camera device, so there was previously no way to
        // do this except standing at the camera and tapping its screen.
        // camera.html streams a downsampled still of its own calibration
        // view back after each tap (see its own startRemoteCalibration
        // comment); the listener never gets live video, just a frame
        // per step, which keeps this cheap enough for the relay's plain
        // JSON-over-WebSocket transport.
        if (msg.type === "remote-calib-start" && ws.role === "listener") {
          broadcastToCameras({ type: "remote-calib-start" });
          return;
        }
        if (msg.type === "remote-calib-cancel" && ws.role === "listener") {
          broadcastToCameras({ type: "remote-calib-cancel" });
          return;
        }
        if (msg.type === "remote-calib-tap" && ws.role === "listener") {
          broadcastToCameras({ type: "remote-calib-tap", fx: msg.fx, fy: msg.fy });
          return;
        }
        if (msg.type === "calib-frame" && ws.role === "camera") {
          broadcastToListeners({ type: "calib-frame", dataUrl: msg.dataUrl, step: msg.step, done: !!msg.done, failed: msg.failed || null });
          return;
        }

        // Remote camera (lens) selection - same request/reply plus
        // listener-initiated-action shape as the pairs above. Kept
        // independent of remote-calib-start/cancel since picking a lens
        // is useful even when not actively calibrating.
        if (msg.type === "remote-camera-list-request" && ws.role === "listener") {
          broadcastToCameras({ type: "remote-camera-list-request" });
          return;
        }
        if (msg.type === "remote-camera-list" && ws.role === "camera") {
          broadcastToListeners({ type: "remote-camera-list", devices: Array.isArray(msg.devices) ? msg.devices : [], currentDeviceId: msg.currentDeviceId || null });
          return;
        }
        if (msg.type === "remote-camera-select" && ws.role === "listener" && msg.deviceId) {
          broadcastToCameras({ type: "remote-camera-select", deviceId: msg.deviceId });
          return;
        }

        // Generic remote-viewer transport - a camera.html?viewer=1
        // instance forwards every click/change/canvas-tap it isn't
        // handling locally (tab switches, help popups) verbatim by
        // element id; the real camera executes it on its own identical
        // DOM, so no camera-side logic needed per feature, just this
        // passthrough. viewer-frame is the matching one-way stream back.
        if (msg.type === "viewer-click" && ws.role === "viewer" && msg.id) {
          broadcastToCameras({ type: "viewer-click", id: msg.id });
          return;
        }
        if (msg.type === "viewer-change" && ws.role === "viewer" && msg.id) {
          broadcastToCameras({ type: "viewer-change", id: msg.id, value: msg.value, checked: msg.checked });
          return;
        }
        if (msg.type === "viewer-canvas-tap" && ws.role === "viewer" && typeof msg.fx === "number" && typeof msg.fy === "number") {
          broadcastToCameras({ type: "viewer-canvas-tap", fx: msg.fx, fy: msg.fy });
          return;
        }
        if (msg.type === "viewer-frame" && ws.role === "camera") {
          broadcastToViewers({ type: "viewer-frame", dataUrl: msg.dataUrl, elements: msg.elements || {} });
          return;
        }
      });

      ws.on("close", function () {
        listenerSockets.delete(ws);
        var wasCamera = cameraSockets.delete(ws);
        if (wasCamera) broadcastToListeners({ type: "camera-presence", cameras: cameraSockets.size });
        if (ws.role === "viewer") {
          viewerSockets.delete(ws);
          if (viewerSockets.size === 0) broadcastToCameras({ type: "hello-viewer-disconnected" });
        }
      });
    });

    return wss;
  }

  return { attachToServer: attachToServer };
}

// Single-server convenience wrapper - what server/server.js uses (it only
// ever has one httpServer, so there's no shared-state need). The
// standalone build calls createCameraRelay() directly instead, so it can
// attach the one shared relay to two servers - see that function's own
// comment on why.
function attachCameraRelay(httpServer, WebSocket) {
  return createCameraRelay(WebSocket).attachToServer(httpServer);
}

module.exports = { attachCameraRelay: attachCameraRelay, createCameraRelay: createCameraRelay };
