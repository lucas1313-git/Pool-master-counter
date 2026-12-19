# Camera protocol - the contract between a camera app and the scoreboard

**Version 2** - 2026-12-10. Written down from what `camera.html`, `server/camera-relay.js` and
`js/camera-client.js` actually do today, so that **any** camera app - the camera page, a native iPad
app with an external Brio, a program on the Mac - can drive the scoreboard by speaking it. The
scoreboard can't tell which one it's talking to.

**Version 2 drops player recognition** (the owner, 2026-12-10: "the player recognition is not
accurate enough for being used. remove what is related to player recognition"). The camera follows
bodies, cue sticks and balls; it never says **who** anyone is. Whose shot it is comes from the
scoreboard itself - the player selected on its number pad or card, else whose turn its event bar
says it is. Version 1's `player_up`, `player-states`, `idle-states`, `enroll-*`, `enrollment-*`,
`roster`, `turn_confirmed`, `expected-shooter`, `settings` and the names in `candidate`, `shot` and
`cue_event` are gone: the relay drops them like any other unknown message, and the scoreboard
ignores them.

The rule behind it: **only processed information crosses** - events, counts, boxes, states. The
video stays inside the camera app (the two optional exceptions are listed under
[Privacy](#privacy)).

---

## 1. Who talks to whom

```
 camera app ──(role "camera")──┐
                                ├──  local server: /ws-camera  ──(role "listener")── scoreboard
 remote view (optional) ─(role "viewer")─┘
```

- **The local server** (`server/camera-relay.js`, inside the desktop app) is a relay: it forwards
  messages between the three roles. It keeps nothing, has no login and works on the local network
  only.
- **Same device** - the camera page running inside the scoreboard (an iframe) - uses the very same
  message objects through `window.postMessage` instead of the server (no `hello`). A native module
  inside the iOS app would do the same through the app's JavaScript bridge.

## 2. Connecting

| | |
|---|---|
| URL | `ws://<computer>:4173/ws-camera`, or `wss://<computer>:4174/ws-camera` (the desktop app serves http on 4173 and https on 4174) |
| Frames | JSON text, one message per frame, every message has a `type` |
| First message | `{ "type": "hello", "role": "camera" }` |
| Lost connection | reconnect every few seconds; say `hello` again |

On iOS/iPadOS a native app needs `NSAllowsLocalNetworking` (App Transport Security) for `ws://` to a
local address, and `NSLocalNetworkUsageDescription`; for `wss://` it has to accept the server's own
certificate.

---

## 3. What a camera app MUST send

### `camera-status` - the three status lights
```json
{ "type": "camera-status", "status": { "link": "connected", "models": "ready", "camera": "active", "view": "ok", "viewFor": 1797000000000 } }
```
| light | codes |
|---|---|
| `link` | `connecting`, `connected`, `disconnected`, `same-device` |
| `models` | `loading`, `ready`, `failed` |
| `camera` | `starting`, `active`, `stopped`, `error` |
| `view` | `ok`, `moved` (the camera's own picture - before the app's zoom and turn - no longer matches the one kept after the table was calibrated: the camera moved, or its own auto-framing is on) |
| `viewFor` | the table calibration's time (ms) that `view` is about; `0` when not calibrated |

Send on connect and on every change.

How often `moved` can come: the camera looks only while nobody's near the table, at most every 15 s,
never in the first 10 s after the camera (re)opens, and says `moved` after two looks in a row that
don't match. The app's zoom, its upside-down turn and the recording's 🎥 Follow the shooter crop
never count. The board shows one quiet line (a status, not an alert) per `viewFor`: gone on OK or
when `view` is `ok` again, and not shown again until the table is calibrated again.

### `shot` - the table busy, and the shots
```json
{ "type": "shot", "phase": "end", "shot": true, "moved": 12, "beganAgo": 6400, "aimAgo": 5200, "endAgo": 2100, "pocketAgo": [3100], "ts": 1792200000000 }
```
`phase`: `begin` (`aiming`), `end` (`shot` bool, `moved`, `beganAgo`, `aimAgo`, `endAgo`,
`pocketAgo`), `watch` (`ok`, `why`, `busy`, every ~3 s). A shot runs from the player getting down
on it (or the table starting to move) to everything on the table being still again; `shot` = the
balls ended up somewhere else (not someone leaning over or walking past). Times are **milliseconds
ago** at sending, so the two clocks don't have to agree. `watch` with `ok: false` and a `why`
("calibrate the table") when it can't watch. `pocketAgo`: when a ball went into a pocket during the
shot (ms ago, newest first, up to 40) - a 🏆 winning shot's clip ends 2 s after the last one before
the win was entered. Any game, ball tracking on or not; needs a calibrated table.

**The scoreboard** shows the table busy or idle and the shots tonight in Visual Scoring, lights the
card of its own shooter (the player selected, else the event bar's turn) on each `shot: true`,
restarts the shot clock when "Start from the camera" is ticked, and passes the messages on to the
recording page (🎯 Auto cue).

---

## 4. What it SHOULD send

| message | fields | what the scoreboard does with it |
|---|---|---|
| `candidate` | `stance` (`upright`/`bent`/`unknown`), `angle`, `cue` (bool), `shootingVia` (`cue`/`cue-hidden`/null), `rawPoseConfidence`, `keypointConfFloor`, `tooFarFromRail` | "what the camera sees right now", every frame (3-4 a second) - someone upright or bent over at the table, a cue over the cloth, nobody. Drives the camera line in Visual Scoring and the debug log. No names. |
| `ball_pocketed` | `count`, `scratch` (bool), `objectRemaining`, `ts` | **Straight Pool with ball tracking on:** credits the board's shooter (the player selected, else the event bar's turn) `+count` (a scratch: `-1`) and says so. Send only once the table has been still for the confirmation passes after a shot. |
| `ball_rerack`, `ball_reappeared` | `count`, `objectRemaining`, `ts` | a notice only - never a credit. |
| `framing` | `table` [left, top, right, bottom], `shooter` (the same, or null), `aiming` (bool), `camera` (the camera's name), `aspect` (its picture's width / height), `ts` | for the recording page's **🎥 Follow the shooter**, passed on to it by the scoreboard (about twice a second). The boxes are fractions (0 to 1) of the camera's **own** picture - before any zoom or half turn the camera page applies - so the recording, with the same camera and a crop of its own, finds them in its picture. `shooter` is the box round the body down on a shot (bent over the table, or holding a cue over the cloth) - a place, not a name - only while someone is. The recording follows only when `camera` and `aspect` match its own camera. Needs a calibrated table. |
| `cue_event` | `event` (`detected`/`gone`/`fewer`), `lengthIn`, `count`, `ts` | the Cue debug mode's log and voice. |
| `camera-settings-state` | `settings: { key: value }` | what the app is using, shown in Visual Scoring > Capture Settings. Keys the scoreboard knows: `bendEnterAngle`, `bendExitAngle`, `railDistanceInches`, `ballConfirmPasses`, `ballSensitivity` (1-10, how different from the empty felt a ball must be; 5 standard), `ballTrackingEnabled`, `cueDetectionEnabled`, `walkingPathsEnabled`, `labsEnabled`, `zoom` (1-3, centred), `flip180` (camera mounted upside down). Send what applies. |
| `remote-camera-list` | `devices: [{ deviceId, label }]`, `currentDeviceId` | the camera picker in Visual Scoring > Select Camera. Send when the camera starts. |

## 5. What it must LISTEN for

| message (from the scoreboard) | fields | expected |
|---|---|---|
| `ball_feedback` | `kind` (`false_positive`/`missed`), `delta`, `ts` | a person corrected an automatic ball credit - learn from it. |
| `camera-settings` | `settings: { key: value }` | a change made on the scoreboard - apply what applies, then send `camera-settings-state`. |
| `camera-settings-request` | - | send `camera-settings-state`. |
| `remote-camera-list-request`, `remote-camera-select` (`deviceId`) | | send the list / switch to that camera. |

The camera page also answers `remote-calib-start` / `-tap` / `-cancel` (table calibration from the
scoreboard), `open-wizard` / `show-tab` (the scoreboard's Table calibration button, same device) and
the remote view's `viewer-*` messages; an external app may ignore them and offer its own setup
instead.

## 6. Limits of version 2

- **The server forwards only the message types and fields listed above** - each field is copied
  by name (`server/camera-relay.js`). A new message, or a new field on an existing one, is dropped
  until the server is taught it.
- **No version or app name in `hello`.** Proposed: `{ "type": "hello", "role": "camera",
  "protocol": 2, "app": "PMC Vision", "appVersion": "1.0" }`, passed on to the scoreboard in
  `camera-presence`, so it can show which camera app is connected.
- **Several cameras at once** are relayed, but the scoreboard treats their shots and balls alike - a
  second camera would need its own id on every message.

## Privacy

The camera keeps nothing about who anyone is: no appearance samples, no names (version 1's samples -
`~/.pool-master-counter/camera-enrollments.json` on the computer, the camera page's own in the
browser - are no longer read or written; what a device already had is left where it is). Nothing
visual leaves a camera app except, and only on request:
- `calib-frame` - one small still per tap while the table is calibrated from the scoreboard;
- `viewer-frame` - a small still every 1.5 s, only while someone has the remote view open.

An external app can leave both out; everything else is numbers, boxes and states.

## A minimal session

```
→ { "type": "hello", "role": "camera" }
→ { "type": "camera-status", "status": { "link": "connected", "models": "loading", "camera": "starting" } }
← { "type": "camera-settings-request" }
→ { "type": "camera-settings-state", "settings": { "bendEnterAngle": 30, "ballTrackingEnabled": true } }
→ { "type": "camera-status", "status": { "link": "connected", "models": "ready", "camera": "active", "view": "ok" } }
→ { "type": "candidate", "stance": "bent", "angle": 52, "cue": true, "shootingVia": "cue" } (3-4 a second)
→ { "type": "shot", "phase": "begin", "aiming": true, "ts": 1792200000000 }
→ { "type": "shot", "phase": "end", "shot": true, "moved": 12, "beganAgo": 6400, "aimAgo": 6400, "endAgo": 2100, "pocketAgo": [3100], "ts": 1792200006400 }
→ { "type": "ball_pocketed", "count": 1, "scratch": false, "objectRemaining": 13, "ts": 1792200007000 }
← { "type": "ball_feedback", "kind": "false_positive", "delta": -1, "ts": 1792200009000 }   (the scorer pressed -)
```
(→ app to scoreboard, ← scoreboard to app)
