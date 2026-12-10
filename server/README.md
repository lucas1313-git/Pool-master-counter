# Group Session server

Lets a second phone on the same WiFi join and control a live Pool Master
Counter scoring session - no internet, no App Store, nothing installed on
the joining device beyond a browser.

## Run it

```
cd server
npm install
npm start
```

### Prefer not to use the command line?

Download a portable desktop build instead - no git, no Node.js, no
terminal. It starts this same server and opens your browser to it; no
admin rights, no registry changes, nothing to uninstall beyond dragging
one file to the trash. Get it from the app's own Group Session page (it
shows a download link once it detects you're not currently running the
relay), or directly from
[the latest release](https://github.com/lucas1313-git/Pool-master-counter-releases/releases/tag/desktop-latest).

It isn't code-signed (no paid developer certificate), so your OS will show
one security warning the first time you run it - that's expected for a
free, independent app:
- **Mac:** a real `.dmg` disk image - open it and drag Pool Master
  Counter into Applications. First launch only, macOS will say it can't
  verify the app is free of malware (ad-hoc signed, no paid Apple
  developer certificate) - on macOS 15 (Sequoia) and later, right-click →
  Open no longer bypasses this the way it used to; instead open Terminal
  and run `xattr -d com.apple.quarantine /Applications/PoolMasterCounter.app`,
  then open it normally. (Older macOS: right-click the app → Open → Open
  still works.) Launching it opens a Terminal window to run the server in
  - keep that window open while hosting, close it to stop.
- **Windows:** click "More info" → "Run anyway" on the SmartScreen prompt.
- **Linux:** mark the file executable first (`chmod +x`, or via your file
  manager's Properties → Permissions) if it doesn't run directly.

These builds are produced by `installer/` (a separate self-contained
subdirectory, same pattern as this one) via
`.github/workflows/build-desktop.yml`, rebuilt automatically whenever the
app changes on `main`.

The console prints the LAN URL to open on the host device, and the join
URL/QR for everyone else. Both are also shown on the host's own "Group
Session" page in the app once you open it through this server (not a
plain `file://` or other static server - hosting only works when the app
is being served by this relay).

LAN-only, no encryption on plain http - meant for a local network (e.g. the
WiFi at a pool hall), not the public internet. Don't port-forward this.

### Pairing devices

Anyone can reach the server on the WiFi, so it only answers devices paired
with it (`pairing.js`): every `/api/...`, `/voice` and WebSocket request
from an unpaired device gets `401`. The app's pages themselves stay open,
so a new device can show the pairing screen.

- **This computer** never needs pairing (a request from the machine itself,
  not set off by some other website).
- **A phone or tablet**: open the scoreboard on it and type the 6-digit code
  shown on the computer under **📱 Paired devices** (also printed in the
  console at start-up) - or scan that panel's QR code, or the Multi Tables
  join QR, or the camera setup QR, which carry the code. Each code works
  for 30 minutes; a paired device stays paired (a cookie). The panel lists
  paired devices and forgets one, or all.
- **The Siri Shortcut and the iPad camera app** can't type a code: they use
  the address the panel shows (`...?device=<key>`) - for Siri, the 🎤 voice
  sheet's steps already include it; for the iPad camera app, type it as the
  scoreboard's address. `/voice` is POST-only.
- Paired devices are kept in `~/.pool-master-counter/paired-devices.json`.

## The camera (shots, cue sticks, balls)

An optional add-on: a phone mounted over the table watches the players'
bodies, the cue sticks and the balls, and tells the scoreboard when a
shot is played, which balls went in (Straight Pool), and where the
shooter is for the recordings - via the same relay server. Group Session
works fine without any of this.

**It doesn't tell who anyone is** (2026-12-10: player recognition -
enrolling players, appearance samples, naming the shooter - was removed:
"not accurate enough for being used"). Whose shot it is comes from the
scoreboard: the player selected on its number pad or card, else whose
turn its event bar says it is.

**The easiest way to set this up is the in-app wizards, not the manual
steps below** - once the relay is running, tap "📷 Set Up Camera" for a
guided link/QR code to the second phone, and that phone's own
`camera.html` walks through the rest (camera permission, table
calibration, mounting) on its own first visit, or anytime via
"🧙 Re-run Setup Wizard" in its Settings panel. The rest of this section
is the manual/reference version of the same steps, useful if you want to
understand what the wizards are actually doing or need to do one of them
outside the guided flow.

Pose detection runs entirely in the phone's browser via
[`@tensorflow-models/pose-detection`](https://github.com/tensorflow/tfjs-models/tree/master/pose-detection)
(MoveNet) and [`@tensorflow/tfjs`](https://github.com/tensorflow/tfjs)
(Apache 2.0, vendored under `camera/` - see `camera/tfjs.LICENSE.txt`),
loading its own model weights from `camera/models/`. Nothing leaves the
LAN, and the relay only ever sees events, counts and boxes - never
images (except the remote view's and remote calibration's small stills,
on request) and never anything about who someone is.

**Be realistic about what this is**: a heuristic, not a precise system.
Several thresholds need tuning on-site against the debug overlay before
it's reliable at your actual table and lighting.

### HTTPS setup (required for the camera page)

iOS Safari refuses `getUserMedia()` (camera access) entirely over plain
HTTP, except on `localhost` - and the phone running the camera page is a
*different device* from the one running this server, so `localhost`
doesn't apply. There are two ways to get HTTPS, depending on which way
you're running the relay:

**Using the desktop app** (see "Prefer not to use the command line?"
above): nothing to do. It generates its own self-signed certificate
automatically on first launch and serves the camera page over HTTPS on
its own port (one more than the port it prints for everything else - the
startup log prints the exact URL to use). The one unavoidable step: the
first time a phone visits that URL, Safari shows a "This Connection Is
Not Private" warning, since nobody vouches for a self-signed cert - tap
"Show Details" → "visit this website" once, and from then on it behaves
like any other HTTPS page. No mkcert, no terminal, no root CA to export.
Local/LAN use of everything else (Group Session, just scoring on this
machine) is completely unaffected - still plain HTTP on the original port,
exactly as before.

**Using `server/server.js` from a terminal**: since you're already past
needing a GUI-only path, use a real CA-backed cert via
[mkcert](https://github.com/FiloSottile/mkcert) instead - no "untrusted
certificate" warning on the phone at all, at the cost of a bit more setup:

```
brew install mkcert          # macOS; see mkcert's own README for other OSes
mkcert -install              # trusts mkcert's root CA on THIS machine
mkcert -key-file key.pem -cert-file cert.pem localhost 127.0.0.1 <your-LAN-IP>
```

Find `<your-LAN-IP>` from this server's own startup log (it's printed
every time), or `ipconfig getifaddr en0` on Mac. Then run the server
pointed at that cert/key:

```
SSL_CERT_PATH=./cert.pem SSL_KEY_PATH=./key.pem PORT=4173 npm start
```

The startup log switches to `https://` URLs (and adds a camera page
link) once it picks up a valid cert/key pair; without them it still
runs, over plain HTTP, with a warning that the camera page won't work.

Two gotchas worth knowing before you rely on this at a real table:

- **A LAN-IP cert breaks the moment DHCP reassigns that address** - most
  home/venue routers keep a device's IP stable for a long time, but it's
  not guaranteed. An mDNS hostname (e.g. `pool-master.local`, via
  `mkcert ... pool-master.local`) is more durable, but depends on
  multicast DNS actually working on that WiFi - some venues run an
  AP-isolated "guest" network that silently breaks mDNS discovery
  between devices. If joining by hostname doesn't work, fall back to the
  IP and re-issue the cert if/when the IP changes.
- **Trusting the cert on the iPhone is a separate, manual, one-time
  step** - `mkcert -install` only trusts the CA on the machine you ran it
  on. To get the *same* CA trusted on the iPhone: AirDrop or email
  yourself the CA file (`mkcert -CAROOT` prints its folder; the file is
  `rootCA.pem`), open it on the iPhone to install it as a profile
  (Settings → Profile Downloaded → Install), **then** go to Settings →
  General → About → Certificate Trust Settings and manually enable full
  trust for it - installing the profile alone isn't enough for Safari to
  accept it. Needed once per iPhone; re-do it only if you regenerate the
  CA itself (not needed when you just re-issue a cert for a new IP).

### Calibrating the table (optional, do this first)

Tap the "Table" tab, pick your table size (7/8/9/10-foot, snooker, or
custom inches), then tap "Detect table automatically" with the **whole
table visible and empty** - no balls, rack, or cue on it. It finds the
felt by color and works out the 4 corners itself; no tapping needed.

This is the most fragile part of the whole feature - it's looking for the
largest region of a plausible felt color (green, blue, burgundy/red, or
grey) filling a sensible but not overwhelming portion of the frame.
Expect it to fail outright on an unusual felt color, bad lighting, glare,
or anything left sitting on the table, rather than silently calibrating
against the wrong thing - if it can't find a clear match, or the match
looks suspiciously like it ate the whole frame (a wall, say), it says so
instead of guessing. If it won't cooperate, tap "Calibrate manually
instead" and tap the table's 4 playing-surface corners on the live feed
yourself, in order around the rectangle, after confirming whether your
first-to-second tap traces the short end or the long side.

Either way, this gives the camera real measurements, so "is this person
close enough to the table to be shooting" becomes an actual calibrated
distance from the rails rather than a guessed pixel threshold - and it
works correctly from every side of the table, not just whichever one is
closest to the camera. Saved to this phone's own storage. The cue
sticks, the balls, the pockets and the recordings' winning shots all
need it; without it the camera only sees people bend over.

### Watching the table

Once HTTPS is running, open `https://<lan-ip>:<port>/camera.html` in
Safari **on the phone that will watch the table** (not the tablet
running the scoreboard). It needs camera permission the first time.

- **Recognize** (the default tab) shows what the camera notices: someone
  upright or bent over at the table, a cue over the cloth, the shots.
  A shot is a player getting down on it (bent over, or a cue held out
  over the cloth) until the balls are still again somewhere else; the
  scoreboard counts it and lights the card of its own shooter.
- **Settings** (gear panel at the bottom): the bent-over angle
  thresholds (two values, for stability - stance has to clearly commit to
  bending before it counts, and clearly commit back to upright before it
  resets), the max distance from the rail (needs the Table tab
  calibrated to mean anything), ball tracking and cue detection. All of
  this needs **on-site tuning** - watch the debug overlay (draws the
  detected body box, stance, angle, the walking paths and the distance
  from the rail) while adjusting. The scoreboard's Visual Scoring >
  ⚙️ Capture Settings shows and changes the same values.
- A ball the camera sees pocketed (Straight Pool, ball tracking on at
  both ends) is credited on the tablet only when no overlay - a win
  celebration, a settings dialog, etc. - is open, and the tablet's own
  "📷 Camera tracking" switch is on.

### Mounting the phone

- **Power**: plug it in. Continuously running the camera and a
  detection model drains the battery fast - treat this as a fixture, not
  a phone someone might also want to check messages on.
- **Keep Safari in front**: enable Guided Access (Settings →
  Accessibility → Guided Access, then triple-click the side/home button
  once it's mounted) so an accidental tap can't background the page or
  put the phone to sleep mid-session; at minimum, turn off Auto-Lock
  (Settings → Display & Brightness → Auto-Lock → Never) - the page's own
  Wake Lock request helps but isn't supported on every iOS version.
- **Framing**: aim for the whole table and the floor round it, where the
  players stand to shoot - high, looking down, along one of the long
  sides. Test with the debug overlay on before leaving it unattended.
