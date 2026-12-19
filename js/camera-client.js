// The camera - tablet-side listener. Deliberately a separate file from
// js/app.js (not merged into that 30,000-line IIFE) so this feature can be
// updated/replaced on its own, per explicit request. The ONLY touchpoint
// with the rest of the app is window.PMCCameraBridge (defined at the very
// end of js/app.js) - this file never reaches into app.js any other way.
//
// Connects to the relay's /ws-camera endpoint (see server/camera-relay.js)
// as role "listener" and hands the camera's news to the bridge: what it
// sees right now ("candidate"), the shots, the framing, the balls, the cue,
// its status and settings. (2026-12-10: player recognition removed - the
// camera no longer names anyone, so player_up, the roster, turn_confirmed,
// the number pad's camera keys and the enrollment messages went.)
(function () {
  "use strict";

  var WS_PATH = "/ws-camera";
  var RECONNECT_DELAY_MS = 3000;
  // Polls the on/off toggle rather than needing js/app.js to push a
  // "settings changed" event - the two files share no event bus by
  // design (see PMCCameraBridge's own comment), so this is the simplest
  // way to react to the camera-input checkbox being flipped at runtime
  // without enlarging that bridge any further. Also what keeps this file
  // from ever opening a WebSocket at all for the overwhelming majority
  // of users who never turn this feature on - connecting is deliberately
  // gated on the toggle, not attempted unconditionally on every page load.
  var POLL_ENABLED_MS = 3000;

  var ws = null;
  var reconnectTimer = null;
  var ballFeedbackRegistered = false;
  var captureSettingsRegistered = false;

  function bridgeReady() {
    return !!window.PMCCameraBridge;
  }

  // Ball tracking (Straight Pool): the camera's between-shots inventory
  // events go to the bridge, and the keypad's corrections come back to the
  // camera (registered through the poll loop below rather than a bare
  // one-time call at load, since script load order between this file and
  // js/app.js's IIFE isn't guaranteed - the bridge may not exist yet the
  // instant this file runs).
  function handleBallEvent(msg) {
    if (!bridgeReady() || typeof window.PMCCameraBridge.reportBallEvent !== "function") return;
    window.PMCCameraBridge.reportBallEvent(msg);
  }
  // Capture settings (Visual Scoring > Capture Settings): the phone says
  // what it's using, and the tablet's changes go back to it.
  function handleCameraSettingsState(msg) {
    if (!bridgeReady() || typeof window.PMCCameraBridge.reportCameraSettings !== "function") return;
    window.PMCCameraBridge.reportCameraSettings(msg.settings, true);
  }
  function sendCaptureSettings(patch) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify({ type: "camera-settings", settings: patch }));
    } catch (e) {}
  }

  // Cue stick over the table - only Cue debug mode does anything with
  // these (see PMCCameraBridge.reportCueEvent).
  function handleCueEvent(msg) {
    if (!bridgeReady() || typeof window.PMCCameraBridge.reportCueEvent !== "function") return;
    window.PMCCameraBridge.reportCueEvent(msg);
  }
  function sendBallFeedback(feedback) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify({ type: "ball_feedback", kind: feedback.kind, delta: feedback.delta, ts: feedback.ts }));
    } catch (e) {}
  }

  function wsUrl() {
    var proto = location.protocol === "https:" ? "wss:" : "ws:";
    return proto + "//" + location.host + WS_PATH;
  }

  // Live "what does the camera currently see" (someone upright or bent
  // over at the table, nobody) - just forwards straight into the bridge;
  // nothing here needs to react to it independently.
  function handleCandidateSeen(msg) {
    if (!bridgeReady() || typeof window.PMCCameraBridge.reportCandidateSeen !== "function") return;
    window.PMCCameraBridge.reportCandidateSeen(msg.stance, msg.angle, msg.rawPoseConfidence, msg.keypointConfFloor, msg.tooFarFromRail);
  }

  // Remote calibration: lets the Players panel drive camera.html's own
  // manual-tap calibration from this (listener) device instead of
  // requiring anyone to touch the camera device - see
  // server/camera-relay.js's protocol comment for the message shapes.
  // Outbound sends are exposed as plain PMCCameraBridge methods (assigned
  // once bridgeReady, same guarded-registration pattern pollEnabled
  // already uses for onBallFeedback) rather than routed through a
  // registered callback, since - unlike a ball correction - nothing in
  // js/app.js needs to originate these on its own; they only ever fire
  // in direct response to a person interacting with the remote-calibration
  // overlay, so a plain callable is simpler than a registration slot.
  var remoteCalibMethodsRegistered = false;
  function registerRemoteCalibMethods() {
    window.PMCCameraBridge.startRemoteCalibration = function () {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      try { ws.send(JSON.stringify({ type: "remote-calib-start" })); } catch (e) {}
    };
    window.PMCCameraBridge.cancelRemoteCalibration = function () {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      try { ws.send(JSON.stringify({ type: "remote-calib-cancel" })); } catch (e) {}
    };
    window.PMCCameraBridge.sendRemoteCalibTap = function (fx, fy) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      try { ws.send(JSON.stringify({ type: "remote-calib-tap", fx: fx, fy: fy })); } catch (e) {}
    };
    // Remote camera (lens) selection - independent of the calibration
    // start/cancel/tap trio above, same reasoning as camera-relay.js's
    // own comment: picking a lens is useful before framing/calibrating,
    // not only during it.
    window.PMCCameraBridge.requestRemoteCameraList = function () {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      try { ws.send(JSON.stringify({ type: "remote-camera-list-request" })); } catch (e) {}
    };
    window.PMCCameraBridge.selectRemoteCamera = function (deviceId) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      try { ws.send(JSON.stringify({ type: "remote-camera-select", deviceId: deviceId })); } catch (e) {}
    };
  }
  function handleCalibFrame(msg) {
    if (!bridgeReady() || !window.PMCCameraBridge.reportCalibFrame) return;
    window.PMCCameraBridge.reportCalibFrame({
      dataUrl: msg.dataUrl || null,
      step: msg.step || null,
      done: !!msg.done,
      failed: msg.failed || null
    });
  }
  function handleRemoteCameraList(msg) {
    if (!bridgeReady() || !window.PMCCameraBridge.reportRemoteCameraList) return;
    window.PMCCameraBridge.reportRemoteCameraList({
      devices: Array.isArray(msg.devices) ? msg.devices : [],
      currentDeviceId: msg.currentDeviceId || null
    });
  }


  function scheduleReconnect() {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(function () {
      reconnectTimer = null;
      if (bridgeReady() && window.PMCCameraBridge.isEnabled()) connect();
    }, RECONNECT_DELAY_MS);
  }

  function connect() {
    if (ws) return;
    try {
      ws = new WebSocket(wsUrl());
    } catch (e) {
      ws = null;
      scheduleReconnect();
      return;
    }
    ws.addEventListener("open", function () {
      try {
        ws.send(JSON.stringify({ type: "hello", role: "listener" }));
        ws.send(JSON.stringify({ type: "camera-settings-request" }));
      } catch (e) {}
    });
    ws.addEventListener("message", function (event) {
      var msg;
      try {
        msg = JSON.parse(event.data);
      } catch (e) {
        return;
      }
      if (msg.type === "candidate") handleCandidateSeen(msg);
      else if (msg.type === "calib-frame") handleCalibFrame(msg);
      else if (msg.type === "remote-camera-list") handleRemoteCameraList(msg);
      else if (msg.type === "ball_pocketed" || msg.type === "ball_rerack" || msg.type === "ball_reappeared") handleBallEvent(msg);
      else if (msg.type === "cue_event") handleCueEvent(msg);
      else if (msg.type === "shot" && bridgeReady() && typeof window.PMCCameraBridge.reportShot === "function") window.PMCCameraBridge.reportShot(msg);
      else if (msg.type === "framing" && bridgeReady() && typeof window.PMCCameraBridge.reportFraming === "function") window.PMCCameraBridge.reportFraming(msg);
      else if (msg.type === "camera-settings-state") handleCameraSettingsState(msg);
      else if (msg.type === "camera-status" && bridgeReady() && typeof window.PMCCameraBridge.reportCameraStatus === "function") window.PMCCameraBridge.reportCameraStatus(msg.status, true);
      else if (msg.type === "camera-presence" && bridgeReady() && typeof window.PMCCameraBridge.reportCameraPresence === "function") window.PMCCameraBridge.reportCameraPresence(msg.cameras);
    });
    ws.addEventListener("close", function () {
      ws = null;
      if (bridgeReady() && typeof window.PMCCameraBridge.reportCameraDisconnected === "function") window.PMCCameraBridge.reportCameraDisconnected();
      scheduleReconnect();
    });
    // No separate "error" handling needed - a WebSocket always fires
    // "close" right after "error", so the reconnect scheduled there
    // covers this too.
  }

  function disconnect() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (ws) {
      try {
        ws.close();
      } catch (e) {}
      ws = null;
    }
  }

  function pollEnabled() {
    if (!bridgeReady()) return;
    if (!ballFeedbackRegistered && typeof window.PMCCameraBridge.onBallFeedback === "function") {
      window.PMCCameraBridge.onBallFeedback(sendBallFeedback);
      ballFeedbackRegistered = true;
    }
    if (!captureSettingsRegistered && typeof window.PMCCameraBridge.onCaptureSettingsChange === "function") {
      window.PMCCameraBridge.onCaptureSettingsChange(sendCaptureSettings);
      captureSettingsRegistered = true;
    }
    if (!remoteCalibMethodsRegistered) {
      registerRemoteCalibMethods();
      remoteCalibMethodsRegistered = true;
    }
    var enabled = window.PMCCameraBridge.isEnabled();
    if (enabled && !ws) connect();
    else if (!enabled && ws) disconnect();
  }

  setInterval(pollEnabled, POLL_ENABLED_MS);
  pollEnabled();
})();
