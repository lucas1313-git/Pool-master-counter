# Local test and build tools

Not part of the app - helpers for testing and for running this machine's own copy of it.

- `publicbuild/build-public.js` - makes the minified copy of the site (`publicbuild/site/`, not
  committed): inline and separate scripts and styles minified, comments and indentation stripped,
  the camera's vendor files and models copied as they are.
- `publicbuild/rebuild_server_min.sh` - rebuilds the local server app (ports 4173 http / 4174
  https) to serve that minified copy; `publicbuild/rebuild_server.sh` puts the plain one back.
  Both use machine-specific paths (the signing-free test server binary, its certificates and
  Node 24) set at the top of each script.
- `publicbuild/noopen/open` - a stand-in `open` so the rebuilt server doesn't open a browser.
- `probe_debug_collapse.js` - browser check of Visual Scoring's collapsible "Debugging the
  camera" section: `node tests/probe_debug_collapse.js http://localhost:4235/ <screenshot dir>`
  against a test server (`HOME=tests/tmphome PORT=4235 node server/server.js`).
- `probe_walking_paths.js` - walks synthetic people through the camera page's real detection loop
  (`PMCCueDebug.posesOverride`) to check walking paths - nameless "w<n>" tracks since player
  recognition went (2026-12-10): someone out of view for a moment comes back on their path with the
  same track id; nobody off the path, nobody two lost paths could be, and nobody after 12 s does;
  crossing walkers keep their ids; back on their path bent over a shot - the same track, bent, and
  nobody named. `node tests/probe_walking_paths.js http://localhost:4236/ [--calibrated]`
  against a test server (`HOME=tests/tmphome PORT=4236 node server/server.js`).
- `probe_room_map.js` - the camera page's room map against a synthetic camera and room: the
  camera's lens, position and height from the table calibration (also with the corners tapped the
  other way round, with tapping errors, and looking nearly straight down); the room's shape from a
  ray-traced depth map (the table's size, the floor, a cabinet, the walls, the camera); synthetic
  walkers projected through the camera into the real detection loop - their spots, each a nameless
  track (no names, no odds), where one who walked out of view could be (a spot just out of the
  camera's sight, the circle capped at 5 ft), back on their path; time spent; every debugging id in
  the SVG. `node tests/probe_room_map.js http://localhost:4237/ [screenshot.png]` against a test
  server (`HOME=tests/tmphome PORT=4237 node server/server.js`).
- `probe_account_pages.js` - 👤 the account pages (signup, signin, forgot-password, reset-password,
  verify-email, account - js/account-client.js, css/account.css) against the backend's contract, with
  no backend: its own server on 4910 (PROBE_PORT to change it) serves the files as Cloudflare does
  (/signin is signin.html) and an in-memory fake of /api/account/* that checks each POST's Origin and
  JSON as the real one does - and, like it, requires a confirmed email address (sign-up signs nobody
  in, sign-in for an unconfirmed address 403 email_not_verified, email/resend { email } without a
  session, 202 for any address).
  Not signed in, /account goes to /signin; sign up - the checks before sending (nothing sent), a weak
  password and a taken email inline under their fields, 👁 Show, the button off while it's sent, then
  "📧 Check your email" (the address in bold, no session cookie, 🔁 Send it again - and 429); sign in
  before confirming - "Confirm your email address first", Send the link again (gone when another
  address is typed), a wrong password still "don't match"; the link from the email - opening it
  confirms nothing (no POST), "Confirm my email" does, then Sign in, not signed in; the account page -
  ✓ Confirmed, no resend any more, change the password (wrong current one, weak, done), sign out, a
  session the backend refuses (403) → sign in; sign in - wrong password, 429, by keyboard, ?next= on
  this site only
  (//evil.example and the paths the browser tidies into it - /.//evil.example, /..//, /%2e//, /./\ -
  → the account page), the links carrying it; forgot - the same sentence whatever the email (202), an
  error (400 invalid_input, 500, 429) said instead with the form kept; reset from the link - the code
  out of the address bar and out of every Referer, too short, done (signed in), a used link, no code;
  verify - a used link (a new-link form: the same sentence whatever the address, 429), a server error
  then the button again, signed in (Go to my account, the session unchanged), no code; Turnstile
  with a site key in the config (a stand-in for Cloudflare's script: its token sent, a new one after
  turnstile_failed - on forgot too, never "we've sent a link" then; a box of its own for Send it
  again, sign in's Send the link again and the verify page's new-link form); French (the new states
  too); analytics on: nothing typed, no
  link code in what it sends; no backend (a 404 page): "Accounts aren't available right now";
  links as the page is addressed (signin → signup, signin.html → signup.html); every form method=post
  (with scripts off, Enter puts no password in the address); framed by another site: hidden, by this
  site: shown; nothing wider than 390px; no page errors; 📞 (2026-12-07) the phone number field and the
  notice above the sign-up button, a bad number caught before sending, the account page's phone (shown,
  changed, "Add your phone number" for an account without one). 106 checks. `node tests/probe_account_pages.js
  [screenshot dir]` (PMC_SITE=<dir> for another build - the public one; in a worktree without
  tests/node_modules, NODE_PATH=<the main checkout>/tests/node_modules).
- `probe_accounts_e2e.js` - 👤🔐 the account pages against the REAL accounts backend (2026-12-06
  security review). It starts the backend's Node server itself (`node accounts/src/node/cli.ts
  --static <repo> --db :memory:` on 4911, E2E_PORT to change it; development mode, so emails land in
  the dev outbox), drives the pages in headless Chrome, reads each emailed link from `GET
  /api/account/dev/outbox`, and stops the server at the end. Sign up → no session, "📧 Check your
  email" → sign in refused (403 email_not_verified; the page's "Confirm your email address first") →
  Send the link again (a second email) → the outbox link opened: nothing confirmed (no POST, sign-in
  still 403) until "Confirm my email" is pressed, which signs nobody in → sign in works (the cookie
  HttpOnly, SameSite=Lax, not in document.cookie); the used link again (the new-link form: the same
  sentence for an unknown and a confirmed address, nothing sent to either); a second user confirmed
  from another browser; a third never confirmed, then a password reset - confirmed and signed in;
  sign out → sign in; a wrong password; forgot (the same sentence for an unknown email, nothing
  sent to it) → the reset link (its code out of the address bar, a weak password refused with the
  link kept) → signed in, the other browser signed out, the link only once, the old password refused;
  change the password (wrong current, weak, done) - this browser kept with a new session token, the
  others signed out; ?next=/.//evil.example stays on the site; the sign-in limit (the 11th wrong
  password per email from one IP, then the right one too: "Too many tries. Please wait 15 minutes";
  429 + Retry-After); from Node: a foreign or missing Origin → 403, the API's security headers, no
  CORS; no page errors; no typed password in the server's log; 📞 (2026-12-07) sign-up with a phone number,
  GET /me has it, the account page changes it, a foreign Origin can't. 56 checks, ~50 s.
  `node tests/probe_accounts_e2e.js` (once: `cd accounts && npm ci`; NODE_PATH as above in a worktree).
- `probe_passkeys.js` - 🔑 passkeys (2026-12-08) on the real pages against the REAL accounts backend (its own Node
  server on PASSKEY_PORT, 5610 by default - this probe's ports are 5600-5649; a temp SQLite; the dev outbox) with
  Chrome's virtual authenticator (CDP WebAuthn: a platform authenticator with user verification). The email box is
  "username webauthn" and the browser's passkey offer waits in it; account.html's 🔑 Passkeys card - Add a passkey
  asks for the password (a wrong one under its field), the browser makes a discoverable credential for rpId localhost
  with the account's user handle, the list, the address emailed, the same device again refused, ✏️ Rename; signing in
  by picking the offered passkey and with the 🔑 button, both on to ?next=; "last used"; 🗑 Remove (asked first) with
  the browser told which passkeys remain; the removed one says so and asks the browser to forget it (no retry loop);
  no passkey UI without WebAuthn or with a backend whose GET config doesn't say passkeys; French; no page errors.
  ~15 s. `node tests/probe_passkeys.js [screenshot dir]` (once: `cd accounts && npm ci`; NODE_PATH as above in a
  worktree).
- `test_voice_parser.js` - the voice commands' sentence parser on its own, in Node: every sentence
  on the "Voice commands" sheet and the usual mishearings ("Luke" for Luc, "at one point", "race 2
  7", "Luigi's", "queue score") into the right command and players; unknown and doubled names
  refused; and (P28) the main sentences in French, Spanish, Tagalog and Cantonese - numbers
  ("quatre-vingt-dix", "treinta y cinco", "十五"), points, a win, "undo" - into the same commands.
  `node tests/test_voice_parser.js`
- `probe_voice.js` - voice commands in the page with the microphone replaced by a fake that "hears"
  a given sentence when the hold ends: the number pad's "." key and the 🎤 Talk button held (a tap
  shows the sentences), game / race / rotation / players / teams / points (with the keypad's beep)
  / an 8-ball win with balls left (the "." key not typed into the focused field) / "Nice game" /
  spoken Q-score and score; unknown names, the sheet, phone width.
  `node tests/probe_voice.js http://localhost:4235/ [screenshot dir]` against a test server
  (`HOME=tests/tmphome PORT=4235 node server/server.js`).
- `probe_voice_siri.js` - voice commands from a Siri Shortcut: sentences sent to the server's
  `/voice` (JSON, form, plain text, `?text=`) are done on the open scoreboard and the answer comes
  back as plain text for Siri to speak ("Luc plus 1, now 1"); the page doesn't speak them itself;
  "Help" opens the sheet with the Shortcut's steps and this computer's address; with two
  scoreboards open only the one used last acts; none open: 503.
  `node tests/probe_voice_siri.js http://localhost:4235/` against a test server
  (`HOME=tests/tmphome PORT=4235 node server/server.js`) started after the change.
- `probe_camera_zoom.js` - the camera page's zoom and upside-down turn, with a fake camera playing
  a still test picture (generated into `tmphome/`): the picture zoomed / turned pixel by pixel, the
  camera asked for 4K when zooming, the table calibration and the furniture snapshot converted
  exactly and back to the original when undone, and Zoom / "Camera mounted upside down" set in
  the scoreboard's Capture Settings reaching the camera page. `node tests/probe_camera_zoom.js
  http://localhost:4235/` against a test server (`HOME=tests/tmphome PORT=4235 node server/server.js`).
- `probe_ball_sensitivity.js` - ball detection sensitivity against the empty-room snapshot, on a
  synthetic table (green felt under a lamp, corners under half as bright): the snapshot taken from
  the empty table, then the camera page reopened on the table with a red ball, the cue ball and a
  ball of the felt's own colour 30% darker. At 5 the red and cue balls; at 10 the dark one too and
  no false ball in the dark corners (the snapshot knows the lighting); at 1 the red ball still; the
  pink preview; the slider right under the picture; the setting kept; the scoreboard field.
  `node tests/probe_ball_sensitivity.js http://localhost:4235/ [screenshot dir]` against a test
  server (`HOME=tests/tmphome PORT=4235 node server/server.js`).
- `probe_room_tags.js` - room tags: a fake camera plays a still room photo (any photo of a room with
  a pool table - checked with the public-domain "Pool Table—Valley Forge Farm.jpg" from Wikimedia
  Commons); the empty-room snapshot gets tagged (pool table, chairs...), the tags kept with it and
  back after a reload without the model running again; a "person" inside a tagged picture set
  aside, a bigger one not; one on a tagged chair looking like the empty room set aside; 4 rails and
  6 pockets; the tags drawn on the picture; forgetting the snapshot forgets them.
  `node tests/probe_room_tags.js http://localhost:4235/ <room photo> [screenshot dir]` against a
  test server (`HOME=tests/tmphome PORT=4235 node server/server.js`).
- `probe_recorder.js` - the recording page and its cues end to end: a fake camera (a still test
  picture) in a headless browser, the scoreboard and record.html in two tabs (BroadcastChannel),
  the server keeping the video in `<test HOME>/Movies/Pool Master Counter`: the recording's own
  crop zoom; parts sent to the computer and a new file every 5 s here (each a real video, ffprobe);
  "mark" / "finish" said on the scoreboard (the recording tab in the background) make a cue named
  [player]-vs-[opponent]-[game]-[position]-[duration]-[date]-[time]-cued, never said out loud;
  the score section's ⭐ Cue button and the "/" key set and end one (the button counting), "/"
  still the shot counter's pause when nothing records; the recorded sound (the fake microphone's
  beep, measured) silent for a moment at a cue, then back; cues.html lists it and plays it from
  the recording; "mark" with no recording says so; a cue deleted from its row (asks first); a
  recording that's still recording can't be deleted, a stopped one goes to `<test HOME>/.Trash`
  with its cues, the exported clip kept. The cue viewer (js/cue-viewer.js) on the
  recording page while it records: the cue plays from the file still being written, its start and
  end nudged / set at the playhead and saved (the name's length and time follow), exported on the
  spot (cut, downloaded, kept in Clips, about as long as set), a cue added by hand; then the cues
  page's same viewer plays it from its set start.
  `node tests/probe_recorder.js http://localhost:4235/` against a test server
  (`HOME=tests/tmphome PORT=4235 node server/server.js`).
- `probe_shot_detect.js` - the camera page's shots (for the 🎯 Auto cue) on a synthetic table: a
  looping video where the cue ball rolls to another spot = a shot (begin, then end with `shot:
  true`, the balls moved, "ms ago" times about as long as the rolling), a dark arm sweeping over the
  cloth = not a shot, no calibration = `watch` with ok false. Heard as a listener on /ws-camera.
  `node tests/probe_shot_detect.js http://localhost:4235/` (same test server).
- `probe_auto_cue.js` - the 🎯 Auto cue end to end (scoreboard + recording page, the camera's shots
  fed in through `PMCCameraBridge.reportShot`): dimmed and refused with no camera; "*" then a shot
  -> kept 5 s before the aim to 5 s after the balls stop, the button counting meanwhile; a shot just
  before the press (look-back); a non-shot then nothing -> "No shot within ..." and no clip; cancel;
  "auto cue" said; the recording page's own button and A key; a shot heard twice counted once.
  `node tests/probe_auto_cue.js http://localhost:4235/` (same test server).
- `probe_drive_backup.js` - backups into the linked Google Drive folder: a fake Google Drive for
  desktop under its own test HOME (folders marked with `com.google.drivefs.item-id#S`, as Drive for
  desktop marks them); starts its own server on 4236 with `PMC_CLOUD_STORAGE` and
  `PMC_CLIPBOARD_FILE` (the real clipboard is never touched). The folder found from the link, All
  Data saved straight into it (complete, carrying the link, a second one beside it); a folder not
  synced -> kept in Documents › Pool Master Counter Backups + copied + asked to open the folder; no
  server -> downloaded + asked; a file link -> a plain download; a fresh device importing the file
  gets the link; Import & Replace takes it (its automatic backup kept quietly).
  `node tests/probe_drive_backup.js`.
- `probe_drive_connect.js` - Google Drive signed in with the user's own OAuth client
  (server/google-drive.js), against a fake Google it runs itself on 4299 (sign-in page, token
  endpoint checking PKCE and refresh tokens, revoke, a small Drive with resumable uploads), the
  scoreboard's server on 4237 with a throwaway HOME and `PMC_GOOGLE_*` pointing at the fake. The
  client saved on this computer only (bad ID refused, secret never sent back, file mode 600);
  Connect -> sign-in -> "Connected as ..."; All Data uploaded into the linked folder (no secret or
  token in it); Import lists and reads the folder's backups through the sign-in; the access token
  renewed; Disconnect revokes; a sign-in Google ended -> "press Connect again"; set-up refused from
  another device. `node tests/probe_drive_connect.js`.
- `probe_drive_browser.js` - Google Drive signed in on the device itself (the GitHub page on an
  iPad, no Mac server): the site from a plain file server (no /api, like GitHub Pages) on 4240, a
  fake Google with CORS on 4298 (a fake Google Identity Services library at /gsi/client, a small
  Drive), the page pointed at it by `window.PMC_TEST_GOOGLE_API` / `PMC_TEST_GIS_SRC`. No secret
  field; the ID kept on this device; Connect (full Drive, consent the first time); All Data uploaded
  (no client ID or token in it, the token for this tab only); an hour later the next backup asks
  Google again without consent and still uploads; Import lists and reads; Disconnect revokes.
  `node tests/probe_drive_browser.js`.
- `probe_backup_simple.js` - the simpler Backup & Restore and its rule, no dead ends (every button
  shown can finish its job on this device). The Mac (its server on 4241, a throwaway HOME, a fake
  Google Drive for desktop folder), the GitHub site (a plain file server on 4243) and a pretend tablet
  with a share sheet; a little web server on 4242. Plain words (no API key / client ID / "iCloud
  Sync"); Share Standings in Publish Daily Report, Share Last Session kept; GitHub: nothing
  Google-related (the owner's setup only with ?owner); computer: Downloads; tablet: the share sheet,
  "saved where you chose", cancel said; Mac: the Drive folder straight in, no "isn't set up" scare;
  Restore: a file -> Add / Replace; From a link: a Drive folder synced on the Mac listed, a web
  address read, a Drive folder/file a device can't open -> said, with "Open the link"; phone fit.
  `node tests/probe_backup_simple.js [screenshot dir]`.
- `probe_day_report_share.js` - Publish Daily Report sharing with attachments (the backup and the
  colorful report picture) and the colorful report page's own Share, on a GitHub-like file server
  (4244). Safari only opens the share sheet straight from the tap, so a pretend share sheet notes
  whether it was asked during the tap, and what it got: during the tap, with the backup (no contacts),
  a real PNG and the text. `node tests/probe_day_report_share.js`.
- `probe_race_to_one.js` - a race to 1 is no race: Quick Game's "🎱 Open play" and Current
  Session's "🎯 Single Game" keep a running tally (no "won the tournament" popup, no fanfare, no new
  session, no tournament in the stats, no 🏁, "Wins" on the card); Quick Game's "🏁 Race to [n]" is a
  real race (milestone exactly at n) and is remembered; the leaderboard says "1 win" and "1 tournament
  win". The fanfare is spotted by counting Web Audio oscillators. Its own file server on 4245.
  `node tests/probe_race_to_one.js [screenshot dir]`.
- `probe_pool_day.js` - a night is one "pool day" (5 a.m. to 5 a.m.) and saving keeps all of it:
  Save & Start New Session a week later files a 21:10-00:20 night under the night's own date, for
  every name in it (a player since removed too), and its report is archived once under that date;
  past 200 games the oldest go into the stats before they leave the board; a new Quick Game saves
  the board first, Start Without Saving still drops it; importing a 19:00-01:00 night keeps all 13
  games in Los Angeles and in Manila (time zones emulated). Its own file server on 4246.
  `node tests/probe_pool_day.js`.
- `probe_ratings.js` - ratings that stay right: 600 rated games (past the 500-point history cap)
  give the same ratings and games played on three starts in a row, histories in time order;
  merging another iPad's backup ("Add to what's here") gives the ratings of every game played on one
  device; "José" typed as one character or e + accent, and "Jo  Bob" with two spaces, are one
  player in stats and ratings; "reset all ratings" stays reset after a restart; the rules: both
  players move by the same amount (ratings add up; a regular vs a newcomer: the card's +X/-Y is what
  happens), team games are rated (each side by its average), a longer game counts more (Straight
  Pool to 100: +32 against +12 for a rack), an old team game stays unrated until a recompute. Its
  own file server on 4247. `node tests/probe_ratings.js`.
- `probe_rating_lib.js` - the rating rules moved to js/lib/rating.js (shared with the accounts
  server, for Clubs) rate exactly as js/app.js did: the app before (the commit before
  js/lib/rating.js, from a `git archive` copy) and the app now run the same steps side by side, and
  the saved ratings must be the same byte for byte after each one - a club's history seeded into
  storage (one on one at every weight, free-for-alls, team games, Rotating Teams, an old team game,
  APA league matches, a rating set by hand, a reset): the start's backfill, the recompute after a
  merge, 🔧 Recompute All Ratings, then live on the board (one on one, a free-for-all, a team rack,
  Rotating Teams, an undo from the keypad, a 🗑 delete) and a recompute again; then the edge cases
  (case variants, "José" two ways, a name twice in one game, no unit, 520 games past the history
  cap). In Node, js/lib/rating.js's replay of the club's games gives the app before's ratings
  exactly. `--write-fixture` writes them to accounts/test/fixtures/rating-replay.json (replayed by
  tests/unit/rating.test.js and the accounts tests, in Node and on workerd). Its own file servers
  on 5050 and 5051. `node tests/probe_rating_lib.js [--old <commit>] [--write-fixture]`.
- `probe_storage.js` - storage you can trust: with the storage full, the next score shows the red
  "NOT SAVED" bar (Back up now, See storage), gone again after the next save that works; Backup &
  Restore's storage meter and "What's using it"; 1.5 MB of game logs comes in with little room left
  (they go to IndexedDB - js/big-store.js), while an import that can't be written ("Add to what's
  here" and "Replace") changes no key and no game log and says so; an older version's game logs move
  into the database on the first start and are in the backup; a backup carries the camera page's
  room plan, tags, map options and view, Quick Game's race and the Drive folder link. Fills the
  storage on purpose with a junk key. Its own file server on 4249. `node tests/probe_storage.js`.
  (Tests that read game logs or the report archive read them from IndexedDB - see readBig in
  probe_pool_day.js and the others.)
- `probe_scores.js` - every score is kept, and so is in every backup: a Straight Pool game to 10
  keeps both players' points (10-7) and the race tally, in the players' game logs and the backup
  file; the game that ends a race to 3 holds its final score (3-1); a finished 4-player single
  elimination keeps its game, race, all 3 matches with scores, and the placings (the two semi-final
  losers sharing 3rd). Its own file server on 4250. `node tests/probe_scores.js`.
- `test_brackets.js` (node, no browser) - brackets built the standard way: the real functions pulled
  out of js/app.js and played with random results for every field size 3-64, single and double
  elimination: byes only in round 1, at most one each, to the top seeds (seed 1 meets seed 2 in the
  final when the higher seed wins); the wins needed to take the title differ by at most one; no
  deadlock; everyone out on their 1st/2nd loss; the losers bracket no longer than the standard
  2 x (rounds - 1); nobody's first losers match against the player who just beat them; the grand
  final resets; "Match Similar Ratings" pairs neighbours. `node tests/test_brackets.js`.
- `probe_brackets_ui.js` - the same on screen: 9 players single elimination is a "Round of 16" with
  7 byes and 8 matches to a champion; 6 players double elimination shows "If you lose: Losers R..."
  on every winners match, plays the losers bracket and ends with placings. Its own file server on
  4251. `node tests/probe_brackets_ui.js [screenshot dir]`.
- `probe_tournament_fixes.js` - a tournament director can fix things: ↩ Undo last rack (the game
  and its rating change gone, exactly); ✏️ a finished match's result changed before the next match
  is played (the right player moves on, racks and ratings follow the score), refused once that next
  match is under way, naming it; a walkover (no game, no rating change); a withdrawal in a round
  robin (walkovers, the event finishes); a late player into a round-1 bye; "⚠️ Reset Tournament"
  leaves a tournament in progress alone; Abandon takes out only that tournament's racks and ratings,
  not a casual game meanwhile; a league match's score changed and one deleted, the standings
  following. Its own file server on 4252. `node tests/probe_tournament_fixes.js`.
- `make_voice_pdf.js` - makes `docs/voice-commands.pdf` (and its .html): how to talk to the
  scoreboard, every sentence (from js/voice.js's own SHEET and english.json, so it can't drift),
  the Siri Shortcut set-up with this computer's address, troubleshooting, recording marks.
  `node tests/make_voice_pdf.js [http://<address>:4173]`.
- `probe_setup_layout.js` - Current Session › Tournament Type and the score card line: "🏁 Race to
  [n] wins" beside "🎯 Single Game" (the number in its option, big; Single Game keeps it shown; a tap
  selects it, typing picks Race to Wins; Race to Wins uses it - no question); "Rotate game types
  automatically — change every [n] games" (= Games Rotations' Switch every); Timed Tournament under it
  with "— ends after [n] minutes"; Q-Score and its explanation on one line; "🎱 Now playing 8-Ball -
  target [x] rack — switches to 9-Ball in [y] games." (x, y their own colour, bigger; x keeps the
  rotation's target, y the games left, kept to Switch every).
  `node tests/probe_setup_layout.js http://localhost:4235/ [screenshot dir]`.
- `test_mp4_clip.js` - js/mp4-clip.js in Node: an ffmpeg-made fragmented MP4 (like MediaRecorder's)
  fed to the Indexer in random pieces, then cut at three stretches: each clip starts on the right key
  frame, is as long as asked, decodes cleanly. `node tests/test_mp4_clip.js`.
- `probe_shot_scan_web.js` - 🔍 on the website: js/shot-scan-worker.js (the browser's VideoDecoder +
  js/lib/shot-scan.js) against the Mac's look (server/shot-scan.js, ffmpeg) on the made-up recordings
  of `shot-scan-videos.js`, each laid out three ways (faststart as the Mac's parts, fragmented as a
  browser records, index at the end): the ball in, the shot and the cue ball hit at the same times, no
  ball in by hand, the far end's balls rolling; js/rec-store.js's POST /api/rec/:id/scan: found, kept in
  scan.json under the Mac's key, asked again - no look, progress finished. Own file server (4522).
  `node tests/probe_shot_scan_web.js`.
- `shot-scan-videos.js` - the made-up 🔍 recordings (a table, a cue, a ball into a pocket...) shared by
  test_shot_scan.js and probe_shot_scan_web.js.
- `probe_rec_website.js` - 🎬 recording on the website (js/rec-store.js answering record.html's and
  cues.html's /api/rec/... in the page), on a Cloudflare-like file server (4519) with a fake camera;
  the folder is this browser's storage handed over as if picked (a probe can't drive the folder picker):
  the scoreboard's 🎬 Record opens record.html; no folder: the 📁 line asks; recording with ⭐ mark, ⏸ ▶
  ⏹ writes the Mac's files (session.json with parts, pauses and end, part files their noted size,
  cues.json); the live part plays; ffprobe decodes a part; the scoreboard is heard; a cue plays from
  the folder; a clip: 501 "not on the website yet"; a tab closed mid-recording: its pieces written out
  next time, the recording ended; 🗑 to "Deleted recordings"; cues.html sees the same. Also ⬇ Export
  (Clips/, downloaded, decodes), 🏆 a clip joined across two parts, 📁 the day's cue folder, and 🎞 One
  video made in the browser (js/reel-worker.js: card, caption, 3D scene - an H.264 + AAC MP4 that
  decodes). PMC_BASE=<url> (and PMC_RESOLVE=<host:ip>) runs it against the live site instead.
  `node tests/probe_rec_website.js [screenshot dir]`.
- `probe_local_recorder.js` - 🎬 Record this session (js/local-recorder.js), on a GitHub-like file
  server (4247) with a fake camera and microphone, as a browser with no folder to save to (Chrome on a
  computer gets the recording page - probe_rec_website.js): the panel only without a server and not on an
  iPhone; the header's 🎬 Record opens it; recording (MP4), the score card's ⭐ Cue there (no 🎯 Auto
  cue), "/" sets and ends a cue named as usual; kept on this device with its fragments indexed; ⬇ Save
  clip = an ordinary MP4 about as long as the cue (ffprobe, decodes); the whole recording saved; on a
  tablet Save prepares then "📤 Share it now" opens the share sheet from that tap; 🗑 asks first.
  `node tests/probe_local_recorder.js [screenshot dir]`.

- `test_challonge.js` - Challonge pushes that tell the truth: the real push code (pulled out of
  js/app.js) against a fake Challonge (`challonge_mock.js`). A day pushed mid-day sends only the pairs
  that played (no 1-1 ties for the rest); pushed again, only the new pair and the changed totals; a
  changed score is sent again; "Bob beat Ann" and "Ann beat Bob" are one pair, and an older record's
  roster-order "Dan|Cat" still counts for Cat|Dan; 🔒 Close alone sends the never-played pairs as 1-1
  ties and closes. A round robin tournament: mid-event, later, a corrected score, Close. Every page of
  the match list (66 matches, 25 a page; a Challonge ignoring the page number doesn't loop). Single
  elimination: our seeds make Challonge draw our round 1, every result lands, Challonge's champion is
  ours; a draw it can't copy and Swiss send the roster only; double elimination against a different
  losers bracket stops at the first losers match and sends nothing after. New tournaments are private
  and named "<venue> — <date> — <format>". `node tests/test_challonge.js`.
- `challonge_mock.js` - the fake Challonge v2.1 both Challonge tests use (round robin, single
  elimination drawn the standard way from the seeds, pages of 25).
- `probe_challonge.js` - the same on screen (4253), the fake Challonge answering inside the browser:
  Review Before Pushing lists exactly what goes ("➕", "✏️ ... Challonge has ...", "✓ already on
  Challonge") and says unplayed pairs aren't sent; Push sends just that, private, named after the
  venue typed in the ☁️ Challonge panel; 🔒 Close names the never-played pairs before sending them as
  1–1 ties; a round robin tournament's ☁️ Push opens the dialog for it; a Race to 2 goes to Challonge
  only from the 🏆 screen's ☁️ button, after a confirm, and the day's push then leaves its games out.
  `node tests/probe_challonge.js [screenshot dir]`.
- `test_handicaps.js` - league handicaps and points that match the leagues (the real functions from
  js/app.js): all 36 cells of APA's 8-Ball Games Must Win chart, from both players' Skill Levels, in
  the code and in data/handicap-charts.json (source cited); 8 or 9 for 8-Ball reads as 7; APA 9-Ball
  points to win; handicap off and per-player charts; BCA races from win probability for gaps 0-500
  (never more than twice the base, growing with the gap, fairer than an equal race); APA 8-Ball
  points 3-0 / 2-1 / 2-0; every row and score of APA's 9-Ball Score of Match chart (APA's own
  example: an SL3 who lost with 21 - 13-7); other systems 2 / 1 at half. `node tests/test_handicaps.js`.
- `probe_league_handicap.js` - the same on the league page (4254): an SL7 v an SL6 shows "Race 5–4",
  5-0 is 3-0; an SL7 v an SL3 "Race 6–2", the SL3 winning with the SL7 on the hill is 2-1; 📊 shows
  APA's 6 by 6 grid and the points rule; APA 9-Ball "Points 19–46" with "9-ball +2" on both sides (18
  + 2 = 19, never past the race), the SL6 loser with 30 gets 5 of 20; ✏️ to 19-35 keeps the SL2 the
  winner (14-6). `node tests/probe_league_handicap.js [screenshot dir]`.
- `probe_race_close.js` - races always end (4255): Race to 3 reloaded with the final win's popup
  open closes and archives the race then, exactly once (another reload changes nothing); a board
  left at 6 wins of a race to 5 closes at start-up, its race counted once; the race lowered under
  someone's wins mid-match asks - Cancel puts it back, OK crowns them ("race-to 3").
  `node tests/probe_race_close.js [screenshot dir]`.
- `probe_timed_session.js` - timed sessions end correctly (4256): 20 minutes left survives a reload
  (a paused clock stays paused); the countdown shows beside the shot counter; time up with "finish
  the rack": "⏰ Last rack", ended by the next win - the leader may be waiting (Winner Stays), ties
  go head-to-head, then racks won; the win counts as a tournament won (a timed session); still level:
  playoff or share, the playoff seats only them and puts the seats back after; the rule off ends it
  at once. `node tests/probe_timed_session.js [screenshot dir]`.
- `probe_pairing.js` - the computer's server answers only paired devices (server/pairing.js):
  starts its own server (4257, a throwaway HOME) and plays another device by calling this computer's
  LAN address. Unpaired: every /api, /voice route and both WebSockets 401 (the pages stay open);
  GET /voice gone; this computer allowed, but not when another website set it off; a wrong code
  403, the right one pairs (HttpOnly, SameSite=Strict cookie), Forget, 429 after too many tries;
  the app key (?device=) for Siri and the iPad camera app; paired-devices.json 600, hashes only; in
  a browser: the pairing screen, camera.html?pair= pairs by itself, the computer's 📱 panel; the
  camera viewer keeps no script/picture/link/style/onclick. `node tests/probe_pairing.js [dir]`.
- `test_privacy.js` - the camera keeps nothing about who anyone is (since 2026-12-10): the relay
  stores and forwards no samples or names (a camera's enroll-add / player_up reaches no listener,
  nothing written in its home folder), camera.html has no sample store; the Challonge proxy forwards
  only the app's five calls. `node tests/test_privacy.js`.
- `probe_win_banner.js` - one tap per rack (4258): a race to 5 takes exactly 5 taps on +, each rack
  a banner ("Kim won rack 3 · 3–0"), never a dialog, no duplicate toast, nothing focused; nothing
  appears under the + for 600 ms (the race-won screen too comes after); one race-won screen that
  closes itself after about 6 s with 🔁 Rematch / 👥 New players; ↩ Undo in the banner takes the
  last rack back; 🎱 Balls left only when tapped; "on the hill" and a game change in one banner;
  Celebrations Off: the race won as a banner line. `node tests/probe_win_banner.js [dir]`.
- `probe_undo.js` - real undo and changing who won (4259): racks Kim, Jo, Kim then two ↩ Undo on
  the board (no confirm) - board, game log and both ratings exactly as after rack 1; the board's
  Undo has its own shape and sits 52+ px (10 mm on an iPad) from every +; Straight Pool won at
  100-87, Undo gives 99-87 back; Winner Stays seats and line come back; 🔄 Change winner gives the
  rack to Jo (ratings follow); Recent Games ✏️ on a past game moves the Leaderboard (Ann 8/Bob 4 to
  7/5), 🗑 asks then removes a game. `node tests/probe_undo.js [screenshot dir]`.
- `probe_board_home.js` - the scoreboard is the home screen (4260): with Kim v Jo racing to 5 the
  app opens in Focus Mode at 1180x820, 820x1180, 390x844 and 1920x1080 with the first + fully on
  the first screen; ☰ Menu › More › Everything brings the panels back and the next launch is on
  the board again; a toast never takes a tap meant for what's under it; 🎱 Game › Edit the lineup…
  opens Games Rotations where it can be seen;
  nobody playing: the board says so and ▶️ New game opens Quick Game, which lands on the board;
  after the welcome's (☰ Menu › Players) "Get to it now" one player alone gets "Nobody to play against yet" and
  ▶️ New game with their name filled in.
  `node tests/probe_board_home.js [screenshot dir]`.
- `probe_board_layout.js` - the board's layout (4266), Kim v Jo at 1180x820: top bar ⚙️ Quick settings (☰ Menu,
  ↩ Undo, 🎱 Game in it) / one line, no setting on the board; 🎱 Game changes nothing until Apply,
  then Straight Pool + race to 7 + Winner Stays at once, said in the banner; 8/9/10 rotation chip;
  practice; Teams split A/B (1/1 and 2/2); ☰ Menu has ▶️ New game then Players … Language (60 px
  rows), Backup opens its panel in view, Tournament its page, Theme and Voice work from it; one
  primary (▶️ New game) when nothing runs; cards are name, score, then a 130+ px + (2 and 4
  players), no − on 8-Ball, a small round − on Straight Pool; ⇄ bench rows 60 px, Ann takes
  Kim's seat; drag handles only in Arrange; picking a player moves nothing; the hill lights one
  card; 390x844 fits. `node tests/probe_board_layout.js [screenshot dir]`.
- `probe_board_fit.js` - the board fits the screen (4351), at 390x844 to 1440x900, on the board and
  🔍 Show all, with a recorded night's buttons (⏹ 🎤 ⭐ 🎯, ⚙️ Quick settings open), the camera's icon
  and the rotation's timeline: nothing past the right edge; the top bar one row (⚙️ Quick settings and
  the line) at iPad/laptop widths; the board's cards fit the height
  (two players, a phone's two rows); name, score and + inside each card; iPad landscape keeps its
  130+ px +. `--text=large` / `--text=larger`: the same at 🔠 A+ / A++.
  `node tests/probe_board_fit.js [screenshot dir] [--text=larger]`.
- `probe_board_tier2.js` - the board, tier 2 of the review of 2026-12-09 (4810), at 390x844, 820x1180 and
  1440x900: a rack won is a toast at the foot ("Kim won rack 1 · 1–0 · ↩ Undo · More · ✕", over a phone's bottom
  bar), over no name or ⇄, every button 44+ px; More: Change winner, 🎱 Balls left (− + ✔ OK), each saved; ↩ takes
  the rack back; gone after 6 s or at the next score; a typed digit opens More, Enter keeps it; a race won: its
  screen, never the toast too (Celebrations Off: the toast says it); ⛰️ on the hill a ribbon on the card (a team's
  too), no popup; Winner Stays keeps seats (usual, 🍺 bar and Teams boards; ↩ puts them back); 🍺 "Next: Cy, then
  Dee +1"; a phone's bottom bar ↩ Undo · 👥 Players · ☰ Menu (not tablet, desktop, bar board); the board's upper-right
  corner 🔑 Sign in signed out / 👤 My account signed in (an icon on a phone), the bar board's 🔑 small (a fake backend); a tap on 🕐 0/3 or a rating number says what
  it is. `node tests/probe_board_tier2.js [screenshot dir]`.
- `probe_fix_score.js` - ✏️ Fix a score (4353), Kim v Jo at the table, Ann and Bob waiting (Winner
  Stays, race to 5): ☰ Menu opens the sheet, everyone with their race score; + asks who they beat
  and puts that game on record, rated, nobody moving seats; − asks first and takes back their last
  win with its rating change; a rack that would win the race is refused; the bench (⇄) opens it
  too; a reload keeps it; in Teams too (by team - probe_team_play). `node tests/probe_fix_score.js [screenshot dir]`.
- `probe_record_tracking.js` - 🎬 a recording switches the camera's tracking on (4354), a second
  page saying "recording" on the pmc-recorder channel: no camera set up - said, nothing on; this
  device's camera - 📷 camera tracking, 🎱 ball tracking, 🎯 cue detection ticked, the camera page
  starts with them on; unticked mid-recording and ⏸ pause/resume - stay off; a new recording - on
  again; a separate phone - sent once it reports (only what's off), and the 🎱 box reaches it.
  `PORT=… node tests/probe_record_tracking.js [screenshot dir]`.
- `probe_team_play.js` - team play (4355): Current Session's Individual / Teams, 🎱 Winner Stays and
  🔁 Rotating Teams (the Players section's switches; Rotating Teams greyed in Individual); team
  Straight Pool with the voice caught - "Bob and Luc" / the 🏷️ team name, never one player, a
  teammate picked says their name alone, the team's run goes on whoever pots and is kept as the pair's (not a
  player's own), Leaderboard › Teams lists it; ✏️ Fix a score by team (− asks first, + "who did
  they beat?" rated the team way, a race-winning rack refused); ☰ › 🎤 Voice Control opens the
  sentences. `node tests/probe_team_play.js [screenshot dir]`.
- `probe_board_players.js` - the board's own controls (4357): the top bar is ⚙️ Quick settings, 🔍
  Show all and the line - its drop-down 🎤 Voice Control (first, a plain item), ☰ Menu, ↩ Undo, 👥
  Players, 📋 Current Session, 🎱 Current game settings, 🎱 Winner Stays, closed by Escape or a tap elsewhere; no Miss / Safety
  / Foul row on the board; no "Bob & Luc 0 – 0 Kim & Jo" line over the team cards; "Race to [5]" and the rotation's "(0 of
  [5] games)" typed right in the line, in its font; 👥 Players - Playing / Standby, Individual /
  Teams, team letters, someone new, More player controls…; Teams on the number pad - 1 goes round
  team 1's players, said a quarter second later (a team switch the sentence and the player, the
  same team the player alone, quick presses only the last); 🔊 Audio Score's ⏱ wait.
  `node tests/probe_board_players.js [screenshot dir]`.
- `probe_legibility.js` - readable across the room (4267), 4 players racing to 5 at 1180x820: in
  all 19 themes the + sign, digits, names and card label reach 7:1 and APCA Lc 75 (the shooter's
  tinted card too); digits 130+ px tall; no board text under 14 px; RACKS "2 / 5"; a long name on
  one line; Practice asks first (No leaves it off), then PRACTICE · NOT SAVED on the board, its
  switch in Current Session; Sounds Off / Wins only / All respected (a rack won, a Straight Pool
  point) and everything through the volume; the roster's × with ↩ Undo; a toast on the board
  covers no control. `node tests/probe_legibility.js [screenshot dir]`.
- `legible_colors.js` - not a probe: works out each theme's colours for the above (the nearest
  shade reaching 7:1 / Lc 75) and writes the CSS block that follows the themes in style.css.
  `node tests/legible_colors.js <out.css>`.
- `probe_who_plays.js` - who's playing (4268): 8-Ball with four Playing turns Winner Stays on by
  itself (two seated, the banner says so) and a rack only rates the two at the table; Winner Stays
  shows "🔥 Kim: 3 in a row" and "Next up: Ann (then Bob)", seat changes in the banner with the
  streak, no popup, no race; most wins in a row 2 sends Kim to the line; Winner Stays + Race to 2
  is a race per pairing (2-0: Jo out, Ann in, 0-0, no race-won screen); wizard-added players are
  Playing; 15 Ball Rotation keeps four seated; Teams split 2/2, one card per team (one +, one
  number, "Team A 0 – 0 Team B", no scroll), the team's + credits nobody unless a player is picked.
  `node tests/probe_who_plays.js [screenshot dir]`.
- `probe_first_launch.js` - first launch in three taps (4269), from empty storage: one screen (two
  names, 8/9/10/Straight/One Pocket chips, race 5), no email/phone/rating; "Kim", "Jo", Start = a
  scorable 8-Ball race to 5 in 1 tap; two tips once (beside the + and ⚙️ Quick settings), not again after a restart; 9-Ball + race 6 in 3 taps; nothing typed = Player 1 v
  Player 2; More setups opens the wizard, Restore a backup the restore; the wizard in ☰ Menu ›
  More; a player's page has 📇 Email & phone (all on 🧩 Full); a brand-new device starts on 🌱 Basic -
  said on the first screen with ✨ Show everything (also in ☰ Menu), no More setups, no tips; a device
  with players keeps Full. `node tests/probe_first_launch.js [screenshot dir]`.
- `probe_end_night.js` - end of the night (4271): a race to 5 plus 3 racks with no file download;
  ⚙️ › ☰ Menu › 🌙 End night › 📤 Share in 4 taps (10 games, the winner of the night Kim 7–3 and the rule, standings with rating
  changes, "Kim 7 – 3 Jo"; text + picture card, no backup); tonight archived; the Leaderboard says
  7 wins in 10 games like the Day Report; resets only in Backup & Restore; a Straight Pool game's
  100–87 in Recent Games and the Day Report. `node tests/probe_end_night.js [screenshot dir]`.
- `probe_language_readability.js` - 🌐 language and readability, the review's tier 3 (4830): a first start
  in the device's language (fr-CA, es-ES, zh-HK, fil-PH; de-DE and zh-TW English), front page and app, a
  pick winning; 🌐 on the front page and the first window (flags, native names, no menu); 🔊 the score in
  the language's own voice (mocked voices: es-ES Mónica, fr-CA Amélie, Daniel in English, none - French
  still asked, Audio Score's note); 🔠 A++ from ☰ Menu at 390x844 and 820x1180 (130 %, the board fits,
  Help 19 px+, A again); contrast from getComputedStyle in all 19 themes (Hall of Fame, its subtitle,
  Help); 🏆 one "who won tonight" rule - Tony's night (Deb's tournament over Big Ed's 9-2) and Gérard's
  afternoon (Marcel 5-2 over Gérard 5-3) the same in 🌙 End night, its share, the Day Report's panel,
  📋 Copy and the 🎨 colourful report; the clicker line in words; no key missing. ~3 min.
  `node tests/probe_language_readability.js [screenshot dir]`.
- `probe_stream_overlay.js` - the stream overlay, `overlay.html` (4270, 4271): a read-only relay
  guest for an OBS Browser Source. Its own file server with a fake relay on /ws answering the
  overlay's hello with a made-up snapshot (state + the host's board summary): at 1920x1080
  (`layout=lower`) names, "Race to 7", 3-2, Q-Scores, "8-Ball · Rack 6 · Kim Lee breaks", the
  host's theme, in the bottom third, nothing to tap; at 1080x1920 (`layout=vertical`) the same
  stacked; both screenshots (omitBackground) decoded in a canvas: alpha 0 around the scoreboard,
  255 on it. `theme=` beats the host's theme and changes the colours; `lang=french` /
  `cantonese`; `break=alternate` (`first=2`), `break=off`; `ratings=off`; a new snapshot redraws
  it (rack 7, Jo breaks, on the hill lit); the first rack says lag; a snapshot without a board is
  worked out from the state; teams, four players at 15 Ball Rotation, a points race (dots),
  Quick Counter;
  "Waiting for the scoreboard" with no host; a server that wants pairing: "isn't paired" without
  a key, the board with `?device=` (passed on to the ws address); only ever one hello sent per
  connection. Then server/server.js on 4271 (a throwaway HOME): overlay.html served; the scoreboard
  hosting feeds it its board (ratings as on the cards, its theme and a theme change, a rack won);
  the app's own `?join=1` guest still fine; from the LAN address "isn't paired" without the app
  key, the board with `&device=<app key>`. `node tests/probe_stream_overlay.js [screenshot dir]`.
- **test_strings.js** — the app's words (P18), no browser: every key in all five languages, none
  empty, each with the English placeholders - no more, no fewer (a "...One" may drop its count); no English "(target 1)" or "1 wins", no "game(s)"-style plurals in any language, no
  "Q-Score"; no old name in English (Global Stats, Export Stats, Tournament Type, Single game);
  the glossary's rating words (French "cote", Spanish "puntuación" - "classement" / "clasificación"
  are the leaderboard; Cantonese 搶 N, 評分); every key the code, index.html and camera.html name
  exists; every
  count sentence TP picks has its singular in every language. `node tests/test_strings.js`.
- **test_qr.js** — 📲 the QR code drawn in the browser (js/lib/qr.js, 2026-12-29), no browser: against the `qrcode`
  package the Mac server's /api/qr.png uses (server/node_modules), for 8 texts (a host link among them, 1 to 200
  characters) at every level - the same version picked, all 8 masks give the same modules, the penalty rules pick the
  same mask (232 matrices, versions 1 to 10); too long says so; the SVG and the canvas drawing hold the modules.
  `node tests/test_qr.js`.
- **probe_translations.js** — the translation pass (2026-12-09, the review's Gérard and Sofía) on a phone
  (390x844), its own server on 4850: in French and Spanish, the first window, the board, ⚙️ Quick settings and
  the Leaderboard show no raw key, no {{placeholder}}, none of the English the review saw (Standby, Mode Focus,
  Round Robin, Stats, score...), and French a non-breaking space before every ! ? : ; and inside « »; the full
  page's day notes line and Recent Games in the language, plurals right (French 0 and 1 singular); Tagalog's
  📈 History over 4 nights says "· 4 gabi" (a One sentence means 1 alone); no page errors.
  `node tests/probe_translations.js [screenshot dir]`.
- **probe_names.js** — one name per idea (P18) at 1180x820, its own server on 4272: Kim wins a rack
  in an 8-Ball race to 15 - Recent Games "Kim won 8-Ball", no "(target 1)"; ☰ Menu has "All
  players" once (in Stats) and no "Global stats", the header "📊 All players"; the Leaderboard says
  "1 win" (not "1 wins") and "9 wins", the MVP formula folded under "ⓘ How the MVP score works";
  the tournament heading follows the format (Elimination for single and double, Round Robin,
  Swiss); a player's page "💾 Save to history"; in French "1 victoire" / "9 victoires".
  `node tests/probe_names.js [screenshot dir]` (board, leaderboard and tournament screenshots).
- **probe_accessibility.js** — accessibility (P19) at 1180x820, its own server on 4273: every popup
  (42) is a named dialog (role, aria-modal, aria-labelledby); ☰ Menu by keyboard - the focus goes
  in, Tab stays inside, Escape closes it and the focus is back on ☰; End night closes on Escape;
  a rack game's + "Win the rack for Kim", a points game's "Add a point for Kim" / "Take a point
  from Kim"; the score is a real button (Enter picks the player); one polite live region reads
  "Kim won rack 1 ... Score: Kim 1, Jo 0" (the win banner isn't a second one); reduced motion
  stops the score flash; the camera on, no camera icon on the cards (gone with player recognition);
  in French the + says "Gagner la manche pour Kim", no English label is left, and End night's share
  is French ("Kim bat Jo"); camera.html?lang=french has French tabs (no Enroll) and title;
  docs/tagalog-review.md is written. `node tests/probe_accessibility.js [screenshot dir]`.
- **tagalog_review.js** — writes docs/tagalog-review.md: the Tagalog strings still in English
  (identical to English, then mostly English words), for review. `node tests/tagalog_review.js`.
- **test_tiebreaks.js** — round robin and Swiss tie-breaks (P20), no browser: level on wins →
  head-to-head, rack difference, racks won (each split starting over with head-to-head); a circle
  of three decided by rack difference; fully level → a shared place, at the top a playoff asked for
  (played: it decides and orders the placings) or a shared title; a bye is a win with no racks;
  placings "1st", "2nd", "3rd–4th"; round names by distance from the final (9 players → Round of
  16; an old bracket's 5-match round → Quarterfinal). `node tests/test_tiebreaks.js`.
- **test_swiss.js** — 1,000 simulated Swiss events (3-20 players, the default or a chosen number
  of rounds, random results), the app's own pairing: no avoidable rematch (an exhaustive search
  confirms every repeat was unavoidable), each player once a round, a bye only for an odd field
  and a second bye only when every player without one would force a rematch, rounds = the
  organizer's number or ceil(log2 n) and never more than n − 1 (n when odd), every event ends in a
  champion or a playoff asked for; prints the old greedy pairing's avoidable rematches on the same
  rounds. `node tests/test_swiss.js`.
- **probe_tournament_tv.js** — tournament screens fit for a TV (P20) at 1920x1080, its own server
  on 4275: the picker checks tonight's roster (not a past player), 🔎 search, ➕ walk-in; no
  Challonge line unless it's set up; a Rounds box for Swiss only; the live board - names, the match
  score ≥ 120 px with "/ 3", "Race to 3", one + each; 📺 TV fills the screen (score ≥ 200 px),
  Escape leaves; Abandon only in ⋯ More; a round robin circle of 3-1 wins ends "=1" three times,
  scores on every finished card, nobody struck out or crowned, a playoff asked for - played, Ben
  1st, Ann 2nd, Cat 3rd in the standings, the placings and the stored result; 📺 Full-screen
  bracket. `node tests/probe_tournament_tv.js [screenshot dir]`.
- **probe_offline.js** — works offline, survives Safari, backs itself up (P21), its own server on
  4276: a fresh device starts empty (no players, no saved lists, nothing fetched from players/ or
  stats/) on the first-run screen; loaded once (sw.js takes over), offline, reloaded - the board
  opens with Kim and Jo in English and the + scores; a damaged saved scoreboard is kept under
  poolMasterCounter.stateDamaged.* (still after the fresh start's first save) and the app says so;
  persistent storage is asked for at the first save and Backup & Restore shows the answer;
  "💾 Last backup 9 days ago - 1 game since" under the top bar, Later hides it for a day, Back up
  now backs up and it goes; an iPad in Safari gets no Add to Home Screen pop-up (removed 2026-12-08).
  `node tests/probe_offline.js [screenshot dir]`.
- **probe_multi_table.js** — many tables (P22) against server/server.js on 4277 (a throwaway HOME):
  8 players round robin in rounds (7 of 4, everyone once a round); 3 tables fill themselves with six
  different players; a freed table takes the next match in the queue; with auto-assign off ▶ Play
  on a busy player's match is refused and a free one starts; a 4th table fills when auto-assign is
  back on; ↔ Table moves a live match; 📺 Next up shows "Table N: A vs B - go now", every live
  table, the queue and who it waits for, and a QR; over the relay a table's own device
  (?join=1&table=2) has no Abandon / ⋯ More / manage row, scores table 2 on the host, can't score
  another table (a forged action is ignored) and starts a match on table 2; follow.html (no
  pairing, /ws-follow) shows the live tables, the standings and "Me" → my match, and gets only the
  event's summary. Nobody is ever in two live matches. `node tests/probe_multi_table.js [shots]`.
- **test_league_merge.js** — league nights across devices (P23), no browser: standings are the sum
  of the match list; two devices diverging from one league (one adds, deletes and edits, the other
  adds two) merge either way round to the same matches and identical standings, the deleted match
  stays deleted, the later edit wins, a second import changes nothing; an older league's counts
  are kept as a baseline; a season's standings count only it; teams add up their members.
  `node tests/test_league_merge.js`.
- **probe_league_relay.js** — two pages and the relay on a throwaway server (4278): a second
  device (?join=1&table=1, a fresh phone - no first-run screen) shows the host's league and its
  result form; results typed on both (a played match there; a forfeit and a played match here)
  end with identical standings, the matches kept on the host only; the forfeit is unrated; a
  deleted match updates both; ➕ Next week shows Week 2 on both and the next result is week 2.
  `node tests/probe_league_relay.js [screenshot dir]`.
- **probe_league_captain.js** — a league captain's night on a tablet (2026-12-09 review), its own file
  server on 4781: a reloaded League page without the "Let's play" popup (which has a ✕); a team's
  add-a-player field (one tap on Add adds, a tapped suggestion adds, ↵, "Ann, Bob", an unknown name
  asked first); a team match (score on the card and the board, "🏆 … win the team match 2–1", no next
  pair, the teams' table first, Show by week, ↑ in a lineup, ➕ Next week asked); 📤 Night report,
  🌙 End night and its Share with a league night; 📅 the schedule (5 weeks for 6 teams, ▶ Set up
  week 1 on 2 tables, again when one frees up); a no-handicap league with its own points (recounted)
  and 🔎 Focus This Table's big board. `node tests/probe_league_captain.js [screenshot dir]`.
- **test_events.js** — breaks, fouls, safeties and innings (P24), no browser: a run ends on a Miss
  and on a Safety (A runs 10, misses; B safe; A runs 5: high run 10, not 15), innings and
  safeties counted; 14.1 fouls −1 / break foul −2, three on three turns in a row −16 and a re-rack,
  a legal shot clears the streak; the two-foul warning only where a third costs (14.1, 9-, 10-ball);
  a third foul loses the rack in 9-ball; who breaks next (winner, loser, in turn); 15-ball
  rotation: 61 with two players, the leader once nobody can catch them with three (50-40-30 is
  over, 50-40-20 isn't). `node tests/test_events.js`.
- **probe_events.js** — the event bar on an iPad board (P24), its own server on 4279: switched on
  in ☰ 🎱 Game; in 14.1 the bar shows who's at the table, Miss, Safety, Foul −1, Break foul −2, ⋯
  and +2 / +5 / +10; Kim +5 +5, Miss, Jo safe, Kim +5 - high run 10, innings 2/1, 1 safety; Jo's
  three fouls - "⚠️ 2 fouls" on the card, then −16 and a re-rack; 9-Ball (loser breaks): the
  banner's Break & run / Golden break tags, "🎱 Jo breaks", ⋯ › Jo concedes; 15-ball with three at
  48-40-30, +2 ends the frame at 50-40-30; the player page's innings, high run, break & run %,
  racks won on the break and safeties. `node tests/probe_events.js [screenshot dir]`.
- **test_rail_distance.js** — "Max distance from the rail" (P25), no browser, camera.html's own
  functions: 0 on or over the table, the straight-line distance to the nearest rail or corner
  outside it (never negative - the old signed distance let everyone through); the side it's at;
  feet down the camera's line of sight to the floor (a synthetic camera, its homography from the
  table's corners): 12 in beyond the far rail is 12 in out, where the felt's plane put those feet
  over the table; at the table = within the limit and inside the playing area if one is drawn.
  `node tests/test_rail_distance.js`.
- **probe_play_area.js** — who's at the table with a calibrated camera (P25): a synthetic camera
  and synthetic people through camera.html?embedded=1 - 100 in off the near rail isn't at the
  table; 12 in beyond the far rail is, 40 in isn't (feet on the floor); Table tab › ✏️ Draw the
  playing area, four taps, Done - kept with the calibration; then the player off the left-out end
  doesn't count (and isn't picked), until the outline is removed.
  `node tests/probe_play_area.js http://localhost:4235/ [shots]` against a test server.
- **probe_real_detector.js** — the real pose model on a real photo or clip (P25), same-device mode
  (?embedded=1) with a fake camera: MultiPose finds two or more people in one look, each with the
  model's own track id and a walking-path id, the same ids look after look (the old single-pose
  model found one, no id). With a clip (needs ffmpeg): people per look, ids, and how often a
  person kept their id. Use only footage of people who agreed to it.
  `node tests/probe_real_detector.js http://localhost:4235/ <photo or clip> [shots]`.
- **probe_camera_keepalive.js** — the camera through a whole night (P26), its own server on 4282,
  the scoreboard with this device's camera: the wake lock asked for again after the browser lets
  it go; the camera's stream "ended" - "📷 The camera stopped - restarting it…" over the board,
  then a new track and the banner gone; a frozen picture (the video paused, the stall time
  shortened) - "📷 The camera's picture has frozen" over the board, detection stops, the camera
  restarts and the banner goes. `node tests/probe_camera_keepalive.js [shots]`.
- **probe_recorder_night.js** — 🎬 Record this session through a night (P26), its own server on
  4281, a fake camera, the waits shortened: ✨ Highlights (the default) keeps only what the cues
  cover (the clip still cut and decoding, no Play / Save of the whole); a wake lock while
  recording; 🎞️ Everything saved in parts (part 2 decodes, ~6 s); the camera lost - kept, and a
  new recording starts; space running low - stops with a message, everything up to then kept;
  too little space - won't start. `node tests/probe_recorder_night.js [shots]`.
- **test_recorder_retention.js** — the Mac recorder's "Keep recordings" (P26), no browser, a
  throwaway home folder: for good keeps all; 30 days sends the 40-day-old recording to the Trash,
  keeps the 10-day-old one, cuts a not-yet-cut cue as a clip first (with ffmpeg); other values
  read as for good. `node tests/test_recorder_retention.js`.
- **probe_camera_simple.js** — a simpler camera (P27), its own server on 4285 (or PORT), the
  scoreboard with this device's camera on a synthetic table video (the cue ball rolling across,
  looped): no Visual Scoring before a camera; set up in four steps (📷 Set Up Camera, this device's
  camera, Start, the table calibrated by its four corners - Simple mode, what the camera always is
  since player recognition went, 2026-12-10, has no box any more) - the checklist all done and gone;
  DINOv2, depth, room tags and any appearance model never downloaded, no Room map / Enroll tab; the
  rolled ball is a shot on the board ("🎯 1 shot tonight", the player up lights, the selection
  stays); nobody near the table - one look a second; the picture shifted - "📷 The picture no longer
  matches the table calibration", a quiet line over the board, OK hides it, moved back clears it.
  `node tests/probe_camera_simple.js [shots]`.
- **probe_camera_moved.js** — "the camera has moved" only when it did (the owner, 2026-12-12: false
  alerts while playing, many of them). The scoreboard with this device's camera (a still table) and
  record.html in another tab, 🎥 Follow the shooter gliding its crop all along: two minutes
  (MOVED_MINUTES) of the app changing the picture - the camera page's zoom slider (looked at while
  dragged), upside down, the scoreboard's Capture Settings zoom, the camera reopened past 1x -
  never "moved", not one strike, nothing on the board, the kept picture (the camera's own, before
  the zoom and turn) never replaced; no look in the first 10 s after the camera reopens; a real
  shift: moved after two looks, ONE quiet line (a status, taps through it but its OK) naming
  auto-framing; shifted back and forth 4 times: no second line, the camera's log says it once;
  calibrated again: armed again, OK hides it, not again - not even after a reload. Uses the
  worktree's server: `node tests/probe_camera_moved.js http://localhost:6040/ [shots]` (6040-6059).
  On the code before the fix, one minute of zooming gave 8 banners. (The check is OFF in the app since 2026-12-12 - the owner trusts the calibration as made: camera.html MOVE_CHECK_ON; this probe drives it by hand, for the day it's switched back on.)
- **test_camera_light.js** — a lighter camera (P27), no browser: capture capped at 1080p (3x zoom
  asks for 1920 x 1080); Labs off by default, no Simple mode / appearance model / match setting
  left; the public build (needs installer/node_modules' esbuild) carries no OSNet and no
  camera/dino.js, DINOv2's weights stay (room tags); the five About pages say what the camera uses
  (MoveNet, DINOv2, Depth Anything V2), no OSNet. `node tests/test_camera_light.js`.
- **measure_camera_cpu.js** — not a pass/fail test: the camera page with nobody in view for a
  minute - CPU seconds per minute (every Chrome process), the page's main thread, pose passes.
  Run before and after a change. `node tests/measure_camera_cpu.js [seconds]`.
- **probe_voice_bar.js** — voice that works in a bar (P28), its own server on 4286, sentences
  handed in as the recognizer would: "add 3 points to Kim" - a big "🎤 Heard: …" with ↩ Undo, and
  "undo" said puts it back; the banner's Undo after "Jo plus 2"; "play 9-ball" undone; "undo"
  refused once the board changed since; in French the recognizer asks for fr-FR, "ajoute trois
  points à Kim" / "annule", the sheet opens with the French sentences; a clicker's Page Down
  learned, then one press listens and the next stops. `node tests/probe_voice_bar.js [shots]`.
- **unit/*.test.js** and **run_node_checks.js** — `npm test` (P29), what CI runs on every push
  (.github/workflows/unit-tests.yml): node:test unit tests on the pure functions moved to js/lib/
  (the pool day, race math, APA handicaps, brackets, league standings and merging, breaks and
  fouls - 68 tests; since 2026-12-07 the rating rules too, rating.test.js, with the replay of
  accounts/test/fixtures/rating-replay.json), and docs/analytics-events.md against the code,
  analytics-catalogue.test.js), then the Node-only checks above one after the other (a check needing ffmpeg
  or esbuild is skipped, and says so, where there's none). The checks that pull functions out of
  js/app.js read js/lib/ first. `npm test`.
- **measure_all_players.js** — speed on a big history (P29): 40 players, 5,000 games over 200
  nights, the CPU slowed 4x - the time to the board from a cold load, a + tapped on the board
  (median of 5), and ☰ › 📊 All players opening; with --check, All Players must open in under
  300 ms. Before P29's step 2: 1,927 ms (a date formatter made for every game); after: about
  110 ms, a tap 94 -> ~55 ms. `node tests/measure_all_players.js [--check]`.
- **probe_shot_clock.js** — a real shot clock (P31), its own server on 4288, the page's clock moved
  on by the test: 30 s waiting, a tap starts it; a beep at 10 (the clock giant on the board, at
  least 40% of the screen), a beep at 5, the buzzer at 0 - each once; a tap resets it; one +25 s
  extension per player per rack (a second refused, the other player's fine, back after a rack
  won); a ball in restarts it; voice "extension for Kim" / "reset clock"; 35 s from the Game
  sheet. `node tests/probe_shot_clock.js [shots]`.
- **probe_fargo_race.js** — Fargo Fair-Match races (P32), its own server on 4289, nothing let off
  it (FargoRate never asked): both players linked (600 v 500) - FargoRate's chart, 9 and 5,
  "Fargo Fair-Match" on the board, "Race to 5 · Fargo 500" on the card; 200 apart: 9 and 2; one
  not linked, or FargoRate off: the app's own ratings; switched on: Fargo; a tournament match the
  same. `node tests/probe_fargo_race.js [shots]`. The chart's numbers: tests/unit/race-math.test.js.
- **probe_payouts.js** — a tournament's money (P33), its own server on 4290: $20 entry, $5 green
  fee, $20 added, 10% cut, 4 players - a $92 pool, $65 / $27; the table edited and kept; a side
  pot; a Calcutta; played out - the banner, the placings, the Day Report's line; money changed
  after the end followed. `node tests/probe_payouts.js [shots]`. The sums (8, 16, 32 players,
  rounding): tests/unit/payouts.test.js.
- **test_chip_tournament.js** — a chip tournament played out in Node with js/app.js's own engine
  (P34): 12 players, 3 tables, to one player with chips - a chip a game, never more than 3 live,
  nobody on two tables, nobody idle while a table's free, no rematch while someone else waits,
  placings by order out; a withdrawal, a late player. In `npm test`.
- **probe_chip_tournament.js** — a chip tournament on the screen (P34), its own server on 4291: the
  wizard's chip chart, 3 games on 3 tables, 8 games played, 📺 Next up (the TV: the tables, the
  next two in line, everyone's chips), played out to a champion. `node tests/probe_chip_tournament.js [shots]`.
- **test_highlight_reel.js** — a highlight reel from three cued clips on the Mac (P35), in Node with
  a throwaway HOME: 9:16 1080 x 1920 without sound, the score bug burned in (and not without it),
  16:9 1920 x 1080 with sound, a clip no recording covers skipped; 🎞 One video's score cards (their
  fade, the old score rolling into the new, the Ratings, 🐞 debug); 🧊 3D scenes before clips
  (2026-12-04 - a raw H.264 film and one of JPEG pictures, as the page sends them): joined in, silent,
  the card before fading off over a scene, its last picture fading off the clip after it (fade 0: a
  cut), a scene whose clip no recording covers left out, the scenes deleted once made. Needs ffmpeg;
  in `npm test`.
- **probe_one_video_3d.js** — 🎞 One video with 🧊 3D scenes (2026-12-04, "insert the 3d
  representation in between the winning shots ... the 3d timeline when players are matched, they
  start the play, then we see the real winning shot, then the score card"; 2026-12-05, game by game:
  "the animation should not show who wins before we see the winning shot"), its own server on 4477
  with a throwaway HOME: a 3-minute recording with sound, three matches (a race to 3, two single
  racks), five checked cues (two wins of the race's match, a clicked cue, the other two matches'
  wins) - ☐ 🧊 3D scenes off at first, its view greyed, the night's scripts not loaded on cues.html
  or record.html until asked for (then with the page's ?v= tag); ☑ 🎞 One video with the tab in the
  background: "Drawing 3D scene i of 4 · N%" before the clips' bar, four H.264 scenes sent, one
  before every checked win (the user: "every one") - the whole scene (7.4 s, 222 frames at 30 fps:
  zoom, who plays 3 s, the game starting 2 s, its play 1.2 s) when the players changed since the
  scene before (or it's the first), the short one (3.2 s) for the same players, none before the
  clicked cue - each frame's card read: "Kim  v  Jo", "Game 2" with "Kim 1 of 3  ·  Jo 0 of 3",
  "Game 3" with "Kim 1 of 3  ·  Jo 1 of 3", "Kim & Jo sit · Now playing: Bob v Luc", "Game 1" with
  "Bob 0  ·  Luc 0", "Luc sits, Kim is now playing Bob"; the caption "Game 2 · 8-Ball · ... · Kim v
  Jo"; never a winner ("wins!", 🏆, a winning step on the card, "1 – 0"); the video 67.4 s, 1920 x
  1080, sound all along (silent under the scenes), decoding cleanly, dark scenes and the recording
  right after each, the score card before a scene fading off over it; the scenes deleted after; 🧵
  The whole night; no VideoEncoder: JPEG pictures; no page errors. Needs ffmpeg.
  `node tests/probe_one_video_3d.js [screenshot dir]` (keeps frames of the scenes and the first
  scene's H.264 there).
- **probe_highlights.js** — ✨ Tonight's highlights through the Mac's recorder (P35): tonight's
  recording and four cues put in the test server's folder, Kim and Jo said yes, Lee didn't -
  three clips picked, Lee's left out; 9:16 made on the Mac, plays, 📤 Share; Lee says yes: four.
  `node tests/probe_highlights.js http://localhost:4235/ [shots]` against a test server
  (`HOME=tests/tmphome PORT=4235 node server/server.js`).
- **probe_highlights_device.js** — ✨ Tonight's highlights on the iPad (P35), its own server on 4292
  (no /api): the in-app recorder on a fake camera, three cues - the reel made on the device
  (each clip cut by js/mp4-clip.js, played into a canvas with its score bug, recorded), 1280 x 720,
  decodes. `node tests/probe_highlights_device.js [shots]`.
- **probe_table_requests.js** — at the table (2026-10-29 requests), its own server on 4293: 🎱 balls
  left typed on the number pad after a rack of 8-Ball ("1" "2" = 12, Enter), the ✔ OK button,
  none in 9-Ball, a points game; the rotation's game-change popup only once the balls left are in
  (and at once after 9-Ball), Enter closes it; 🎱 Winner Stays on the board with a third player;
  ☰ Menu's first page: 📋 Standings and 🔍 See all. `node tests/probe_table_requests.js [shots]`.
- **probe_game_marks.js** — 🎱 game marks on the Mac's recording (2026-10-29): the scoreboard and
  record.html in two tabs, recording - each rack won a game mark (a moment, kind "game"), a ⭐ cue
  stays a cue; cues.html: blue lines and rows vs gold, the legend, no clip of a game mark (the
  server says 400); none while not recording. `node tests/probe_game_marks.js http://localhost:4235/ [shots]`
  against a test server (`HOME=tests/tmphome PORT=4235 node server/server.js`).
- **probe_game_marks_device.js** — the same on this device's own recorder, its own server on 4297:
  a game mark in the list blue (▶ Play, no ⬇ Save), the ⭐ cue gold, "1 ⭐ · 1 🎱" on the recording.
  `node tests/probe_game_marks_device.js [shots]`. (Retention skipping game marks:
  tests/test_recorder_retention.js.)
- **test_cue_folders.js** — 📁 the daily cue folders (2026-10-29), server/recorder.js in Node with a
  throwaway HOME: yesterday's made on its own ("Pool Master Cues <date> Ann - Ben - Cat", its cues, not
  the game mark), today's made by hand, renamed when someone new is on a cue, deleted to the Trash and
  not made again, a long night's name kept short. Needs ffmpeg; in `npm test`. (The cues page's
  section and 🐢 slow motion: probe_game_marks / probe_game_marks_device.)
- **probe_stop_early.js** — ⏹ stop a race or a tournament early (2026-10-30), its own server on 4300:
  the race's dialog (No winner / Most games won / In Fire 🔥, who decides), In Fire by Kim (the
  race-won screen, "Interrupted results by Kim: ..." in the Day Report), no winner by all players;
  a tournament stopped with most games won by Ben, and one with no winner (closed, noted); Winner
  Stays, one race for everyone (2026-11-19): the leader waiting in line - the dialog lists all
  four, most games won picks him, any of the four decides, his race-won screen.
  `node tests/probe_stop_early.js [shots]`. (☑ clips together: probe_game_marks /
  probe_game_marks_device.)
- **probe_backup_where.js** — 💾 Back up now on a computer: where to (2026-10-30), its own servers on
  4301 (a fake Google Drive for desktop account) and 4302 (none): the account's My Drive › Pool
  Master Counter Backups, 📤 Share…, ⬇️ Downloads, and "drop it in on the web" with no Drive.
  `node tests/probe_backup_where.js [shots]`.
- **probe_app_update.js** — 🆕 a new version after one reload (2026-10-30), its own file server on
  4303 serving the app as version A, B, C: B taken at once (just opened, nothing touched); C, with a
  key pressed: "🆕 A new version ... 🔄 Update now" instead, and Update now takes it.
  `node tests/probe_app_update.js [shots]`.
- **probe_review_shots.js** — 🎯 Review shots and 🏁 After the game on the recording page (2026-12-28), its own
  server on 4319 (a throwaway HOME), a fake camera: the two sections (the player, 🐢 its speed, ⏪ the whole
  recording, ⏮ and ⏪ back X s in 🎯 - "(will keep recording)" smaller in its title while it records; 🏆, 🎞, 🎵, ⬇
  and the list in 🏁), ⚙️ / ❓ / 📋 folded at first, the titles big; a tap shrinks a section (an animation) and it's
  kept (the 🎞️ Cues page beside it folded too), again it grows; ⏮ with no shot, then two camera shots kept - from 5 s
  before the last, again the one before, again "No shot before that one", in 🎯's own line; ⏪ Back 7 s from 🔴 Live,
  the 7 kept, Enter too; stopped - no "(will keep recording)"; a phone's width. `node tests/probe_review_shots.js [shots]`.
- **probe_live_timeline.js** — ⏪ the whole recording while it records (2026-10-30), its own server on
  4304: dragged back (time under the finger, plays from there), ±10 s / ← →, ＋ Add a cue here (N,
  named after the game then), into the file still being recorded (a copy to jump in), 🔴 Live, a
  recording never stopped not "recording", zoom 1 h / 10 min / All on a 2-hour recording.
  `node tests/probe_live_timeline.js [shots]`.
- **probe_record_pause.js** — ⏸ Pause / ▶ Resume the recording (2026-10-30), its own server on 4305
  and the scoreboard: the file so far ended and watchable, no cues or game marks while paused (the
  scoreboard says "paused"), Resume in the same recording (the pause a gap, a click in it plays from
  where it went on), Stop while paused ends at the pause, left-open recordings closed at the next start.
  `node tests/probe_record_pause.js [shots]`.
- **probe_team_rotation.js** — Winner Stays for teams (2026-11-01), its own file server on 4306: six
  playing, Teams - three teams of two in turn (the 🏷️ team names don't pair anyone; someone away
  keeps no old team); at 8-Ball Winner Stays on by itself, two teams at the table and the third in
  line; a rack won - the losing team out, the next in, the streak and "Next up" on the board; ↩ Undo;
  15 Ball Rotation with Winner Stays off - all three at the table; ten players - five teams (A-E);
  four - two teams as before. `node tests/probe_team_rotation.js [shots]`.
- **probe_two_races.js** — 🏁 two races at once (2026-11-01), its own file server on 4307: Kim 2 – 1 Jo
  (race to 3), Luc takes Jo's seat - asked (race 2 v Kim / waits / joins); race 2 scored while Luc's
  at the table, race 1 when Jo's back (each its own score, the top bar shows the other); Kim wins
  race 1 - the race-won screen, race 2 goes on (Kim v Luc); ↩ Undo this win - both back; "Luc
  waits"; Luc set Playing in the roster (v Kim or v Jo). `node tests/probe_two_races.js [shots]`.
- **probe_team_combos.js** — each pair its own team, its own score (2026-11-08), its own file server
  on 4308: Luigi & Luc win two; partners changed - Luigi & Chris at 0 – 0, not Team A's 2; back to the
  first pairs - their 2 again; the standings list every pair; ↩ Undo across a change; a reload.
  `node tests/probe_team_combos.js [shots]`.
- **probe_real_detector.js on a real clip** (P25, 2026-10-30) — 18 s of the user's own recording of
  29 Oct (one player at the near rail walking up and shooting, sound left out), used with the players'
  agreement; it stays on the Mac, never in the repo: `~/Documents/Pool Master Counter Test Clips/
  real-clip-2026-10-29-shot.mp4`. First run: the player found in 113 of 119 looks, one id all along
  (kept 106 of 106). `node tests/probe_real_detector.js http://localhost:4235/ "<that clip>" [shots]`
  against a test server; skip it where the clip isn't there.
- **probe_update_bad_network.js** — 🆕 an update over a bad connection keeps the app's saved copy
  (2026-11-22, "not loading in my tablet"): a new version's worker registered while the server
  answers 500 to everything doesn't take over and the old cache stays whole; the page reloaded
  with no network at all opens all the same; the server back, the new worker takes over
  with its cache whole and the old one goes. Its own file server on 4311:
  `node tests/probe_update_bad_network.js`.
- **probe_leave_closes_night.js** — 🌙 gone from the place, the night closed (2026-12-17, "When my location changes,
  about 1 mile, close the evening and the games, if there is a race and I am gone, close it with the most win games"),
  the browser's location set by the test: the box off until ticked; racks scored at a place make it the night's; still
  there, a position sure only to 3 km, a rack scored a minute ago, the box unticked: nothing closed; 2.2 km away: the
  race closed for the leader (the race-won screen, "Interrupted … most games won"), the night closed, the board at
  0–0; a tie: no winner. The rule: js/lib/club-places.js `left` (tests/unit/club-places.test.js). Its own file server
  on 5244: `node tests/probe_leave_closes_night.js [shots]`.
- **probe_club_places.js** — 📍 the Club of the place (2026-12-16, "use the location ... when I go back to that place, it
  should go by default to that club. It should ask me though"), against the real accounts backend (5372; needs
  `cd accounts && npm ci` once), the browser's location set by the test: the setting off until ticked; a rack scored
  for "Georgian Vault" remembers the place, on the device only (nothing of it in any request); a second Club made
  there: "📍 You're at Georgian Vault. You're playing for Le Bar du Coin - would you like to switch…" - Not now: no
  switch, not asked again for six hours; Switch: the device plays for it; no question when already there, somewhere
  else, for a Club no longer hers, or with the setting off; a place remembered by hand; Forget the places. The rules:
  js/lib/club-places.js (tests/unit/club-places.test.js). `node tests/probe_club_places.js [shots]`.
- **probe_text_parts.js** — 💬 a text written on the 📇 Contact sheet and sent in parts (2026-12-15, "see the whole number
  in the input ... send the sms in parts, never more than 9 phones, so if there are 12 people, send 2 sms to 6 person
  ... write the sms text in the contact sheet"): twelve players - every phone box shows its whole number (1180 and
  820 wide); the message typed on the sheet, kept after a reload; everyone selected: "12 people: 2 texts", each part
  opening Messages with its six numbers and the message and marked ✓; nine people: one text straight to Messages.
  The splitting: js/lib/address-book.js inParts (its unit test). Its own file server on 5243:
  `node tests/probe_text_parts.js [shots]`.
- **probe_address_book.js** — 📒 the address book (2026-12-15, "the system adds the country code to the phone numbers,
  this breaks the connection with my address book ... match the names in my address book with the names I have in the
  game, if they are not in the address book add them"): an iPad in Canada - 💬 Text Selected sends the numbers without
  +1 (France's keeps +33), "Keep numbers as saved" as saved; 📒 Match with my address book reads a contacts file
  (.vcf): found by number or name (ticked), a guess to confirm, the ones not in it; the matches kept on the device
  only and a text then going to the address book's own number; ➕ one contacts file with the missing players; kept
  after a reload. The rules: js/lib/address-book.js (tests/unit/address-book.test.js). Its own file server on 5242:
  `node tests/probe_address_book.js [shots]`.
- **probe_report_preview.js** — 👁 Publish Daily Report › Preview of the message (2026-12-09, "preview the message
  while I'll select compact table or detailed"): three racks, then under Report format the very text the buttons
  send - Table and Compact: 📋 Copy's grid in fixed-width letters, and the plain list Email / Text / Share send
  (with why); Detailed: one message for all, no choice; a note typed is in it; the format kept after a reload; a
  390px phone: the window no wider than the panel. Its own file server on 5241:
  `node tests/probe_report_preview.js [shots]`.
- **probe_hold_to_score.js** — ✋ hold to score (2026-12-09, "a timeout of 1/2 second on clicking score so I
  don't pocket click"): on a phone (390x844, touch) in a rack game a quick tap on + wins nothing and says so, a
  finger kept down fills the card and wins the rack at half a second (once - lifting adds nothing), lifted early
  or slid away: nothing, Enter on the + still scores; a points game keeps its quick taps; the 🍺 bar board the
  same on the card and on the number; a bigger screen with a mouse: clicks as before on the usual board, a
  half-second press on the bar board. Its own file server on 5233: `node tests/probe_hold_to_score.js [shots]`.
- **probe_context_menu.js** — 🖱️ the right-click / two-finger-tap menu (2026-12-28, "if we use right click and 2 finger,
  it should open a menu like all the apps do never do an action directly"), js/context-menu.js with a test menu the
  probe registers on the score cards: a laptop's right click opens #pmc-context-menu (role=menu, three items, the
  browser's menu prevented) at the pointer and inside the viewport, flipped at a card's bottom-right corner; focus on
  the first item, ArrowDown, Enter runs and closes with focus back where it was, Escape and a click outside close with
  nothing run; the players sheet's box and selected text keep the browser's menu; Shift+F10 and the ContextMenu key
  open it under the focused number; a phone's two-finger tap opens it at the midpoint with no hold-to-score, no win
  and no click on the +, while a late second finger, two fingers moved 30 px or one finger open nothing and a
  contextmenu right after the tap adds no second menu; two contextmenu events: one menu; every theme's --bg-panel;
  🔠 A++ taller items; 📊 context_menu_opened { kind, via } and click_ctx_test_one. Its own file server on 4360:
  `node tests/probe_context_menu.js [shots]`.
- **probe_context_card.js** — 🖱️ a score card's menu (2026-12-29, js/app.js cardContextMenu): Ann and Bob in 8-Ball,
  Cid waiting, Ann one win up - a laptop's right click on Ann's card opens her menu (⇄ Switch Player, − take back, ＋
  add a win, ✏️ Fix a score, ✏️ Rename, 🏷️ Nickname, 📊 her page, 🔢 her rating, 📇 email & phone, ↕️ Arrange, 👥
  Players, in that order) and changes nothing; ⇄ opens "who plays instead"; Bob's has no −; Escape gives the focus back
  to the number; Shift+F10 on the number and the ContextMenu key on ⇄ (aria-haspopup="menu") open it there; 🏷️ sets a
  nickname the card shows; ↩ Undo after a rack; a guest's device: 📊, 📇 and 👥 only; a phone's two-finger tap on
  Bob's + opens his menu at the midpoint with no rack and no hold toast (one finger still gets the toast), a finger on
  each card opens the board's menu (a stand-in) instead; 🍺 the bar board the same; 🌱 Basic: ⇄ − ＋ ✏️ 👥 only; a team
  card: ⇄ and 📊 for each of its players. Its own file server on 4361: `node tests/probe_context_card.js [shots]`.
- **probe_context_menu_leaderboard.js** — 🖱️ a Leaderboard row's menu (2026-12-29, js/app.js leaderboardRowContextMenu):
  Ann, Bob and Cid with 12 games each - a right click on the #2 row opens its 8 items in order (📊 Open the page, ❓ why
  here, 🧗 how to climb, 📈 compare in History, 📤 Share as PDF, 📋 copy the line, 🔢 rating, 📇 email & phone), each
  icon once, nothing changed by opening; 📊 opens that player's page; 📈 opens History with the two players picked; 📋
  puts "#2 Bob — …" on the clipboard; ❓ the row's own explanation; Shift+F10 on the name; a phone's two-finger tap on
  #1 opens it, two fingers moved 60 px don't; 🧩 Custom without 📈 History graphs: no 📈; the Teams view's Sharks row:
  📊 for Ann and for Bob, no 📈 / rating / contact, and the menu key on the focused row; "Not ranked yet" (Dee, 6 games):
  📊 her page, ⏳ 4 to go (a line, not to pick), 📇; a best team run (Ann & Bob): 📊 each one's page. Its own file
  server on 4363: `node tests/probe_context_menu_leaderboard.js [shots]`.
- **probe_context_menu_player_page.js** — 🖱️ a player's page, on their name (2026-12-29, js/app.js playerPageContextMenu):
  Bob's h1 (tabindex 0, aria-haspopup) opens 📇 email & phone, 🔢 rating, 🏅 achievements, 📈 Show in History, 📤 Share
  as PDF, 📊 CSV, 💾 save to history, 🗑️ Reset Stats (red, last), each icon once, nothing changed by opening; the ▾
  switcher keeps the browser's menu; 🏅 opens his achievements; 🗑️ asks first and Cancel changes nothing; 📊 downloads
  his CSV (the page's own button too); Shift+F10; 📈 opens History with Bob alone picked; French adds 🌐 the name in this
  language third and opens its box; 🧩 Custom without contacts: no 📇; a phone's two-finger tap. Its own file server on
  4364: `node tests/probe_context_menu_player_page.js [shots]`.
- **probe_gambling.js** — 💰 Gambling (2026-12-29, index.html #gambling-panel, js/app.js renderGamblingNow, the rules in
  js/lib/gambling.js): Luc, Bob, Cid and Dee over two nights (8-Ball with balls left, 9-Ball, 10-Ball, a team game,
  Dee not playing for money); ☰ Menu › 💰 opens the panel in 🏁 After the game; the defaults ($1 a ball, $1 a win, $5
  at 9- and 10-Ball, every game); fewer than two marked: says so; marked: every game at once - Bob owes Luc $7.50,
  Luc owes Cid $5, Bob owes Cid $0.50; a day picked (today): no debts and why, ↺ All games: back; a device saved by
  20261229i ("from today" set by itself) dropped once, a day picked later kept; with the wins and balls behind each; the history between two (no balls at 9-Ball, a
  team game's half), ⚪ a game's balls left put right (in both players' saved copies), a game left out and back; 💵
  Paid amount, more than owed asked first, ✅ Debt paid asked then even, 🗑️ a payment removed; 📈 a dot a row; 9-Ball
  at $10, balls not counted; 🔎 "ci" → Cid (chips, debts, tap to pick), "lc" → Luc; €; reloaded: kept; 💾 a backup
  carries it; a live game with 🧩 Balls left off: two marked players are offered the balls left, two unmarked aren't;
  🌱 Basic: no panel or ☰ row; a phone in French (7,50 $), no sideways scroll; no page errors. Its own file server on
  4367: `node tests/probe_gambling.js [shots]`.
- **probe_gambling_club.js** — 💰 Gambling in a Club (2026-12-30, accounts/src/gambling-routes.ts and js/app.js
  gamblingModel): a real accounts backend (Node, a temporary database, port 5981) serving the app; Olga owns Host Bar,
  Bob plays there (linked to the roster's Bob), Sam is a super manager (ADMIN_EMAILS, reset once). Olga: the Club's
  money games, both debts, hers to change - 💵 a payment, 9-Ball at $10, ⚪ a correction (the game itself unchanged);
  Bob: only his own debt, nothing of Cid's, the prices locked, his payment with Luc taken; Sam: 🏛 Club ▾ (This Club,
  Host Bar, Every Club), Host Bar all of it, Every Club read-only; a server without 💰 (404): the device's, said so.
  `node tests/probe_gambling_club.js`.
- **probe_context_menu_player_rows.js** — 🖱️ a player's page, its rows (2026-12-29, js/app.js playerH2hContextMenu /
  playerTeamContextMenu / playerGameContextMenu / playerSessionContextMenu): Luc, Bob and Cid over two nights (singles,
  and Luc & Cid against Bob); Luc's Head-to-Head row for Bob (tabindex 0, data-other, 7–3) opens 📊 Bob's page, 🎱 The
  games against Bob, 📈 compare, 📋 copy - nothing changed by opening; 🎱 shows as many games as the record; 📋 copies
  "Luc vs Bob 7–3 (70%)" with "Line copied."; Shift+F10; 📊 opens Bob's page; 📈 opens History with Luc and Bob; the
  Teams row (Cid, data-partners): 📊, 🎱 The games with Cid (2), 📋 "Luc and Cid 1–1 (50%)"; a saved night (data-date,
  data-opponents): 📊 Bob, 📊 Cid, 🧊 That night in 3D, 📋 - 🧊 closes the page and unfolds #night-3d-panel on that
  night; a game's line inside it has its own menu (📊 Bob, 📋 the line as it reads, no rating numbers); 🧩 Custom
  without 🧊: no 🧊; a phone's two-finger tap on the H2H row. Its own file server on 4365:
  `node tests/probe_context_menu_player_rows.js [shots]`.
- **probe_context_menu_all_players.js** — 🖱️ an All Players card (2026-12-29, js/app.js allPlayerCardContextMenu): Luc,
  Bob and Cid over two nights; a right click on the 2nd card (data-name) opens 📊 the page, ⬇️ Open the card, 📈 Show in
  History, 📇, 🔢, 📋 - nothing changed by opening; ⬇️ opens the card and the menu then says ⬆️ Fold the card; 📋 copies
  "Bob · 43% win rate" with "Line copied."; Shift+F10 on the card's button; 📈 See as Graph adds 📈 Show Graph (a folded
  card opened, its graph shown); 📊 opens the page; a phone's two-finger tap opens the menu and the card doesn't toggle -
  a click right after the tap is swallowed by js/context-menu.js, a later one opens it. Its own file server on 4366:
  `node tests/probe_context_menu_all_players.js [shots]`.
- **probe_context_menu_contacts.js** — 🖱️ a 📇 Contact sheet row's menu (2026-12-30, js/app.js contactRowContextMenu):
  Luc { email, phone }, Bob { phone }, Ana {}; Luc's row surface opens 📊, 💬 Text Luc, ✉️ Email Luc, 📋 the email, 📋 the
  phone, 🔔 the report (☐), 💬 gets texts (✓), ✅ Select Luc, 🪦 Remove Luc (red, last) - no 🔀, no 🏛; nothing changed
  by opening; Ana's: 📊, ✅, 🪦 only; his email box keeps the browser's menu, his ✅ box opens the row's; ✅ ticks and
  unticks; 🔔 / 💬 from the menu saved and the row's boxes follow; 📋 copies the email ("Line copied."); Bob ticked:
  "Merge with Bob…" opens the merge prompt; 🪦 asks first; the row's own 🔔 / 💬 boxes still save (the hoisted
  setReportFor / setTextsFor); Shift+F10 on the ✅ box; a phone's two-finger tap on "Name" opens it, on the phone box
  doesn't. Its own file server on 4368: `node tests/probe_context_menu_contacts.js [shots]`.
- **probe_night_3d.js** — 🧊 The night in 3D (☰ Menu › Day Report): no games - the panel says so;
  then a night played here (three players at 8-Ball, Winner Stays bringing the next one in): the
  day it picks, the night rebuilt from the saved games (the tally, who came in and who sat down
  between two matches), 🗺️ Map drawn (straight, in 3D), each player's Q-Score on their chip, turned by a drag, the Side view, +,
  ➖ Straight, a player followed, a match's ball tapped for its words, its picture saved;
  🧵 The whole night in its place, a player's ribbon followed, its
  picture a PNG made at once (under iOS's canvas limit), 🖼️ Save as picture a download on a
  computer and the share sheet - from that tap - on a tablet; a light theme; no page errors.
  `node tests/probe_night_3d.js http://localhost:4339/ [shots]` against a test server
  (`HOME=tests/tmphome PORT=4339 node server/server.js`). The night's sums (racks into matches,
  a race, who came in, partners switched, a game filed and still open counted once, the pool
  day, the players' ratings through it and after each game - addRatings; two games for points won
  one each, each game's points by the match's sides): tests/unit/night-timeline.test.js, in `npm test`.
- **probe_analytics.js** — 📊 Usage tracking (js/analytics.js, 2026-12-05): off at first (no
  request to Google, nothing sent); Backup & Restore › 📊 Usage tracking turns it on with a GTM- or G-
  ID ("nope" refused); a panel toggle, a player's page (its screen's name, never the name in the
  browser's address), a theme change and a rack won on the board, each as its event; no player name or
  id anywhere in what went; never in a backup; Turn off stops it; 🎞️ Cues loads it too; one page
  opened, one page_view (2026-12-07: the scoreboard - Google's own page view off with a `set` before
  gtm.js -, `#leaderboard` opened as the page starts, the welcome page). Google's scripts are answered
  with an empty one. `node tests/probe_analytics.js` (its own server on 5150).
- **probe_analytics_events.js** — 📊 the app's own events (docs/analytics-events.md, 2026-12-07, the
  owner: "custom events for wins, registrations, losses ... who win against who"): the account pages
  load no analytics and leave a note; the scoreboard then sends sign_up / email_confirmed / login once
  (not again on a reload; a week-old note dropped); a 1-on-1 rack's match_result, player_win and
  player_loss with the players' codes; ↩ Undo's game_undone; a race won (race_won "2-0", then
  session_started / race_started); a player added and removed, Winner Stays on, a voice command (its
  kind only), 🌙 End night, Reset All Player Stats (backup_made, reset_done), 🧩 Features presets, ▶ New
  game; 🎱 games_played 1 on match_result (GA4's Games played, the Home page); Show player codes (the same
  codes and 🎭 made-up names as the events, shown only); 🎭 made-up
  names (2026-12-28, "use fake names for the players ... representing the country where they are from"):
  the browser in Rome, each code's name beside it - Italy's, two players two names, the same next rack,
  on player_added / player_removed too, letters only and no word of a real name; every event name in
  GA4's form and every other value a number or a code; every event sent in the catalogue's JSON with only
  the parameters it lists; no name, email or typed text in anything sent.
  `node tests/probe_analytics_events.js` (its own server on 5160). The catalogue against the code,
  without a browser (every event and parameter the code sends, the made-up names beside the codes, the
  OWN list, the tables, GA4's limits): tests/unit/analytics-catalogue.test.js, in `npm test`. The
  made-up names themselves (every country's lists whole, the country from the time zone and the
  languages, a woman's family name feminine, never a word of a known name, never one given twice):
  tests/unit/fake-names.test.js, in `npm test`.
  id anywhere in what went; never in a backup; Turn off stops it; 🎞️ Cues loads it too. Google's
  scripts are answered with an empty one. `node tests/probe_analytics.js` (its own server on 4296).
- **probe_front_page.js** — 🏠 the website's front page (welcome.html, 2026-12-07: "very simple "Play"
  "Just a counter" "play 8 ball" "Tournament" "League""), served as poolmastercounter.com serves it (/ the
  welcome page, /play the app, /api/account/me stubbed), its own server on 5217: the five buttons in order
  and "What is Pool Master Counter?" (rack-em/), Sign in and Create an account top right - 👤 Your account
  once signed in; 390px and 1280px with no sideways scroll, all 5 languages, each button's own named click;
  play?start=counter / 8ball start Player 1 v Player 2 with no wizard (a reload, Back and Forward start
  nothing again; Kim and Jo's games filed into their stats first); ▶ Play, 🏆 Tournament and 🏅 League
  show their setup on a new device and the board, the bracket or the league on one in use; 🧩 Features
  hiding them switched back on; play?start=8ball offline with the website's service worker; no page errors.
  `node tests/probe_front_page.js [screenshot dir]`.
- **probe_front_continue.js** — ▶ Continue or 🆕 New game (2026-12-09, the review: a front-page "🍺 Play in a bar"
  mid-night wiped a 2–0 to 0–0), its own server on 4791, a phone: nothing played - ?start=bar starts at once; a game
  today - asked "A game is on the board: Ana 2–0 Bob." with ▶ Continue first (Continue, Enter, Escape keep it, on the
  board the button asked for; 🆕 New game starts a new one); last week's game - 🆕 New game first, a tap beside keeps
  it; the next popup's OK is OK again; ⚙️ Quick settings › 🍺 Bar mode keeps the game; no page errors.
  `node tests/probe_front_continue.js [screenshot dir]`.
- **probe_names_fix.js** — ✏️ names that never glue and a typo fixed for real (2026-12-09, the review: "Marco" fixed
  to "Mark" made a new player; "GérardRoger"), its own server on 4793, a phone: a new name typed over someone with
  games asks ✏️ Rename / ⇄ sits in (Rename: the card, wins, games under the new name; sits in: the old player waiting
  with theirs; Escape: nothing); the wizard's and the Players panel's Add on a name on the list empty the box and say
  why (the wizard takes them in) - the next name never runs into it; the 👥 Players sheet says a Graveyard name in
  words; no page errors. `node tests/probe_names_fix.js [screenshot dir]`.
- **probe_hold_undo.js** — ✋ hold on every touch screen, ⏳ one rack at a time, ↩ kept (2026-12-09, the review), its
  own server on 4794: a touch tablet scores nothing on a quick tap and a rack on a hold; two holds a tenth of a second
  apart score one rack ("One rack at a time"), another after the pause the next; 🎱 Current game settings › ✋ Hold to
  score off makes taps score (kept on the device), on again holds; a desktop mouse scores on a click; ↩ Undo survives a
  reload and takes the rack back; a card's − (asked) can be put back by ↩ ("… - back on the board"); no page errors.
  `node tests/probe_hold_undo.js [screenshot dir]`.
- **probe_tier1_rest.js** — the rest of the review's Tier 1 (2026-12-09), its own server on 4795: the first window
  closes with Escape or a tap beside it; the wizard's Standby seats the player (Winner Stays, two seated: the one seated
  last first in line, said; 44 px buttons) and its summary says Winner Stays; a Winner Stays race won lists everyone who
  played by wins ("Cy 3 · Ann 1 · Bob 0 · Dee 0"), "🏁 The race" not "Tournament goal", no toast over the trophy.
  `node tests/probe_tier1_rest.js [screenshot dir]`.
- **probe_table_ui.js** — at the table (2026-12-09, the signed-in night test: C1 part 4, C3, C5, C6, C7, C8 parts 2-6),
  its own server on 5962 (TABLE_UI_PORT) and the real accounts backend on 5963 (TABLE_UI_BACKEND_PORT; range
  5960-5979): the wizard's step 3 a draft (the board untouched, the list never moving) and 🎱 Start Game a fresh race
  (0–0, two races in the Day Report); 🎱 Current game settings asks "Start a new race (0–0) or keep the score?"; ▶️ New
  game's game chips (the last game played picked), full-width names, four suggestions over nothing, Start above Cancel,
  the order typed on the cards, a clean line (gone-home players stay home, last week's line not carried over); ⏹ a tie
  stopped: "Stopped 1–1: no winner", no trophy, one report line; "Denis & Raf win"; − on a card with no win: "↩ Undo the
  last rack?" puts both players and the line back (with ↩'s snapshots gone too); ✏️ Fix a score at 390 px; whole names
  on the cards at 390x844 and 1366x768 (and teams', both + on a phone's screen); 👥 Players without those gone home
  unless searched; the top bar on one row at 820 px / A++ with a Club, 👤 and a "Table 3"; the tour's Next above the
  +; "🕐 Guest · 0/3 games"; the website asks none of the computer's server addresses; in a Club: ▶️ New game suggests
  its active roster only, a player added on /manage lands gone home, the Club picker "🏛 Le Bar du Coin"; no page
  errors. `node tests/probe_table_ui.js [screenshot dir] [--no-backend]` (the backend part: `cd accounts && npm ci`).
- **probe_club_takeback.js** — ⚠️ a game starter's take-back in a Club (2026-12-09, the signed-in night test: a refused
  void threw away every game still waiting), against the real accounts backend on 5772 (TAKEBACK_PORT, 5770-5779): the
  owner's device makes "Gus Bar", a 🎱 game starter's device scores Luc's rack (sent), then Bob's, and takes Luc's back
  with the card's − - since A4 her own rack of the day: voided in the Club (her role, the board's reason) - and Bob's
  rack still reaches the Club, counted. `node tests/probe_club_takeback.js`.
- **probe_starter_void.js** — 🎱 a game starter takes back his own rack (2026-12-09, A4), against the real accounts
  backend on 5820 (STARTER_VOID_PORT, 5820-5839): Stella's device scores a rack, waits 8 s for the outbox, presses
  ↩ Undo - the Club's game ends up voided (role starter, reason board:undo, nothing left waiting, the Activity says
  whose game and why); the owner's rack, synced to her board, taken back with the card's − is a request for a manager
  ("A manager of Gus Bar was asked…", the game still counted), listed on the owner's /manage under "↩ Take-backs asked
  for" - one tap on Take back voids it; no page errors. `node tests/probe_starter_void.js`.
- **probe_night.js** — 🌙 the end of the evening (2026-12-09, the owner's B3, D1-D5), against the real accounts backend
  on 5990 (NIGHT_PORT, 5980-5999): 🌙 End night is the Club's night ("🏛 Le Bar du Coin · C-000001 - the night of …",
  standings from the Club's games, "1 game on this device isn't in the Club yet" while a rack waits) and a game taken
  back on /manage is gone from it and the Day Report (its title, "Results by matchup") at the next opening; 📇 🔔 report
  per row, 📧 Email Report's boxes and "Email me a copy" (players in bcc=); the ✏️ popup writes no manual rating for an
  email; Change winner… (the game taken back, its corrected copy counted); 📧 the night's results by the server (no
  names); /manage's 🌙 Tonight - Close the night, Paul's "Your night at Club № …", a put-back then needs a reason; Paul's
  👤 dot and 🌙 Your last night, /account's last night, 🧾 Changes to my record with 🚩 This is wrong, the night email
  turned off; ☰ Menu › 📝 Today's report and #day-report bring the panel on the screen; no page errors. ~2 min.
  Then 🌙 Finish the night on the board (2026-12-17): the Club's night already closed and the score still there → the
  board alone back to 0–0; the night open → the Club's night closed too. The Day Report's sends (2026-12-21): 📇 ☐
  "🔔 Gets the report" boxes; 🏛 Email the Club - its sheet of names first, Cancel, Send with a copy; 🏛 Text the Club -
  Luc (no account, the roster's number) with Paul (his account's), 👥 a group text (one Messages, both numbers) or 👤
  individual texts (a button each), the phones' reads in the Activity; 🔔 "Send the report to" - only this night's
  players, only the Club's players (Kim left out each time), kept. `node tests/probe_night.js`.
- **probe_ai_take.js** — 🤖 the AI take (Claude's API answered in the page, never called): the key box, a take written
  and kept for its day, 📋 Copy / 📤 Share, the tone, the errors, the key never in a backup; ✏️ the take in a box to edit
  - kept as typed, "✏️ edited"; 📎 Add it to the report's email and text - off, then on: the edited take after the
  report in the 👁 preview's 📧 · 📱 · 📤 message, kept over a reload (2026-12-21); 🌱 Coach - the winners celebrated,
  the others' progress cheered: each player's past nights go with it (two earlier nights seeded, Sam 0-9 against Alex,
  then a first win), 📰 and 😏 without them, the tone kept (2026-12-28); 📜 Prompt - the tone's prompt filled in (what
  Claude got), a change tried before it's kept ("📜 your prompt"), 💾 kept per tone over a reload, ↺ the app's back only
  once saved, the prompt in a backup (2026-12-28); 📜 your own tones - the box's words kept under a title, "Friendly
  coach by Luc Martin" in the Tone list (no account: the name typed once), Claude gets its words and the history
  (📈 unticked: not), kept over a reload, 🗑 with a second tap (2026-12-28). Needs a file server for the repo:
  `node tests/probe_ai_take.js http://localhost:<port>/`.
- **probe_merge_safety.js** — 🔀 safe player merges on 🛠 Manage Clubs (2026-12-09, the signed-in night test: a manager
  merged the owner's player into his own), against the real accounts backend on 5800 (MERGE_PORT, 5800-5819): the
  owner's Merge… starts with no player picked, shows both players' games, rating and Clubs, asks a second time naming
  both and only then merges; "merged from Sam by Olive Owner · ↺ Un-merge" under the kept player; Activity "Olive Owner
  merged Sam (2 games) into Raf (3 games)"; ↺ Un-merge (asked in the page) gives Sam back his games and rating, Activity
  says so; the manager's Merge… says "ask the owner, Olive Owner" (and the server 403 owner_only); 390px, no page errors.
  `node tests/probe_merge_safety.js [screenshot dir]`.
- **probe_board_truth.js** — 🏛 the board trusts the Club (2026-12-09, the signed-in night test: B1, B2, B4, B6, C2, X2),
  against the real accounts backend on 6020 (BOARD_TRUTH_PORT, 6020-6039): BigEd merged into Big Ed in the Club - the
  board reloaded seats Big Ed, his rack goes to the kept player, no BigEd made again; his card shows the Club's own
  rating, its tap "All Clubs: …"; Denis taken off the roster while seated - his rack isn't sent, "Denis was taken off Le
  Bar du Coin. Play them as a guest tonight?", 🕐 yes: a guest, the rack waiting; Players › Add "Zoe" a guest of the
  night, off the roster; the 📇 Contact sheet - Find and the list first, no ID column, "Merge selected (pick 2) · N
  selected", a phone typed goes to the roster; 🗑️ "Send Marc-André to the Graveyard?" then ↩ Undo - off the Club's
  roster, /manage "Off the roster", the Club's rating with "All Clubs" on its roster, its tab "🪦 Deleted Clubs"; put
  back there: Standby on the board, Bob taken off there: in the board's Graveyard, a game the owner took back gone from
  the board's history; a Club whose code joins need approval: "Your request to join is waiting for a manager"; no page
  errors. `node tests/probe_board_truth.js`.
- **probe_own_devices.js** — 📱 one account, two devices of one Club (2026-12-10, the owner: "the app is stuck in my
  ipad ... i want to be able to change the data in another device"), against the real accounts backend (port 5918 or
  OWN_DEVICES_PORT): the second device of the same account isn't watching (nothing hidden, no "is scoring" banner),
  scores without a question and takes the table over by itself; the first gets that rack at its next sync and scores
  again without a question - every game on Table 1; a device last used 9 hours ago doesn't close the night going on
  elsewhere (the 8-hour rule waits for the shared board's latest). And what's left selected or open on a device doesn't
  keep the other's changes out (2026-12-18): a tick box left selected, the cursor left in a name box (in after 20 s
  left alone), 🌙 Tonight left open. `node tests/probe_own_devices.js`.
- **probe_wizard_rotation.js** — 🧙 the wizard's step 4 (the rotation) is a draft too (2026-12-10, finishing C3): rotation
  on with 9-Ball added - the board still plays 8-Ball; Cancel - the rotation back as it was; again then 🎱 Start - the
  game is 9-Ball, and still after a reload (the rotation's game is now saved with the fresh session). Its own file
  server on 4798. `node tests/probe_wizard_rotation.js`.
- **probe_near_names.js** — 🔤 "Did you mean Big Ed?" when a name is typed over a card and in 👋 Welcome New Player too
  (2026-12-10, finishing A8): "BigEd" over a card - Use Big Ed: he sits in, nobody new; a tap beside: the card as it
  was; Welcome New Player's "Big-Ed": asked, "No, add" adds it as typed. Its own file server on 4800.
  `node tests/probe_near_names.js`.
- **probe_nickname.js** — 🏷️ a nickname beside every name (2026-12-17, the owner: "create an input beside every name
  that I can add a nickname to that person... by default, that will be the nickname. If there is no nickname, use the
  name"): 👥 Players has a Nickname box beside every name; "Bobby" typed → his card shows "Bobby" alone and "Shows:
  Nickname | Name" appears; Name picked → the name; kept after a reload; a rack is recorded under the name; the
  nickname emptied → the name; a team's card "Bobby & Ann Lee"; the 📇 Contact sheet's row has the same box and choice,
  still on one line at 1180 wide. Its own file server on 5245. `node tests/probe_nickname.js [screenshot dir]`.
- **probe_page_zones.js** — 🔍 Show all in parts, a swipe that folds, and the 🦋 morph (2026-12-20, the owner: "swipe
  to open and close the folded divs ... the top menu should be also foldable", then "At the top would be that foldable
  menu, swipeable. After that, the scorecard. Under the scorecard, a mega section called Play Settings ... And under
  that ... After the Game", then "a fade in, fade out in between the section, like it's a metamorphic"): the order
  on an iPad (☰ Menu, the score cards, 🎱 Play settings, 🏁 After the game), every panel in a part; a tap and a swipe
  (either way) fold and unfold a part, a panel's own bar and its folded line; down or short: nothing; kept over a
  reload; a panel's address unfolds its part; the board has no bars; Back to the board / Show all are a view
  transition that leaves nothing behind; an iPhone. Its own file server on 5247.
  `node tests/probe_page_zones.js [screenshot dir]`.
- **probe_credit_row.js** — a team card's "Who potted the winning ball" and its names on one line, or not shown (2026-12-20, the owner: "try your best to put them in one line when the screen is wide, if there is no room, just don't show that section by example on a phone"): a wide screen, the owner's iPad (smaller, then the names alone), a phone (not shown) - on the board and on the full page.
- **probe_session_fold.js** — 🔍 a new session starts with the full page folded (2026-12-20, the owner: "the swipe
  sections should be closed by default at the beginning of a session. a session starts after a 2 hours no activity in
  the score board", js/app.js maybeFoldPageForSession): a device that never scored comes folded; a session going on
  stays as left; 1 h 59 after a rack nothing folds, 2 h 01 the three parts, their panels and <details> do (the score
  cards untouched); once a pause (unfolded after it stays, over a reload too); never under a hand (a touch on the full
  page in those 2 hours); a panel asked for by name still opens. The page's clock is moved on (probe.shiftMs). Its
  own file server on 5251.   `node tests/probe_session_fold.js [screenshot dir]`.
- **probe_night_idle.js** — 🌙 a night that closes itself (2026-12-09, the owner: "If I don't use the app for 8 hours, no
  event, consider the day done please"): the last rack 9 hours ago - the app opens at 0–0 with the same two players,
  "Last night is closed…", the racks filed in their stats; 2 hours ago - as it was; the 🍺 bar board's 🌙 → End night's
  "🌙 Finish the night - scores back to 0–0" in the sheet's foot (2026-12-17: in sight, Done only closes the sheet),
  asked once → 0–0; wins on the board with no game behind them are finished too, and close after 8 hours. Its own file server on 4797. `node tests/probe_night_idle.js [screenshot dir]`.
- **probe_leaderboard_autoshow.js** — 🏆 the Leaderboard never opens by itself over a night being played (2026-12-09,
  the signed-in night test), its own server on 4796: 12 games tonight and the Leaderboard last shown long ago - the app
  opens on the board; the same games last night - on the Leaderboard, as before; a list of names with ratings has the
  comma against the number. `node tests/probe_leaderboard_autoshow.js [screenshot dir]`.
- **probe_night_play.js** — ▶ Play in 🧊 The night in 3D (2026-12-04, "what we need is the actual
  visualisations to be drawn progressively and animated"; "the 3d animation is going too fast"; then
  2026-12-05, game by game: "the 3d animation should show every game ... the game number ... 0 of 5 1 of
  5 ... the animation should not show who wins before we see the winning shot", "we need to read "Luc
  Win!" then ... "Bob sits, Bill is now playing Luc""), its own file server on 4462: a saved night of
  five matches, ten games (Luc v Bob a race to 7 - Luc, Bob, Luc; Luc v Bob again at 9-Ball, two single
  games; Winner Stays: Bob sits, Bill plays Luc; Kim & Jo v Luc & Bill, a team race to 2; Kim v Ann,
  Straight Pool 50-32) - no third chip, no night-show files; every game's Ratings kept (addRatings);
  🗺️ Map at rest whole, its controls (▶, a tick per game and a taller one where who plays is said, 1×
  2× 4×, 🔇, 🎞️), no AudioContext before ▶; the pacing (zoom in 1.2 s, who plays 3 s - none for the
  same players again - each game 2 s starting + 1.2 s of play + 2.5 s its winners, zoom out 1 s: 22.3 /
  13.6 / 10.9 / 22.3 / 10.9 s, the night 82.4 s at 1×); drawn in steps; the card at 24 moments ("Luc
  v  Bob", "Game 1" with "Luc 0 of 7  ·  Bob 0 of 7", "Luc wins!" with "Luc 1 of 7  ·  Bob 0 of 7",
  "Bob wins!" with "1 of 7 · 1 of 7"; the same players at 9-Ball straight to "Game 1" with "Luc 0  ·
  Bob 0", no "of"; "Bob sits, Bill is now playing Luc"; "Kim & Jo are now playing Luc & Bill", "Kim &
  Jo win the race to 2!"; "Jo & Luc & Bill sit, Ann is now playing Kim", "Kim wins 50–32!"); every
  moment of the night looked at - no winner on the card or in the caption before the game's winning
  moment, never "0 – 0", "of" only in a race; the caption ("Game 2 · 8-Ball · 8:08 PM · Luc v Bob" -
  that game's own time - then "🏆 Bob wins!"); the chips and the card's Ratings line game by game
  (before the game, moving at its winning moment, the winners gold while they're up); the zoom (held
  from a match's first game to its last one's winners, the map's own camera untouched); the card's
  holds; drawn on the canvas with a gold flash and rays; a click as each game starts and the bells as
  each is won (6 through match 1); ▶, 🔇, ⏸, 4×; the timeline tapped, dragged, → / ← game to game (and
  on to who plays next); 🖼️ halfway the very same picture as at rest; a drag while it plays takes the
  camera where it is, ⟲ gives the guidance back; played to its end: the very same drawing as before ▶
  (every canvas call); 🧵 The whole night the same (a block more at every match, close up with the
  card, its plate counting from the first game won, the same end); 🎞️ Save as video at 4× from each
  view (26 sounds while it played), Cancel saves nothing; no MediaRecorder - said in words; a light
  theme; a phone: the card fitting across the top, the braid scrolling along; a tablet: the share
  sheet refused after the wait - a download, 📤 shares it from a tap; no page errors. `node
  tests/probe_night_play.js [screenshot dir]` (with a dir it keeps the cards' pictures and the videos
  too, and checks the videos with ffprobe).
- **probe_race_reset.js** — 🏁 Races on this day, ↺ Reset (2026-11-16: "i need to reset the last
  race to as it was not rightly recorded"), its own file server on 4311: yesterday's two saved
  races (a race won, one stopped by hand - older racks, their score only) listed under the 📅
  calendar with times, racks and score; ↺ Reset on the stopped one, asked first: its racks out of
  every player's games, their rating changes taken back, the race won kept; Recover Data has it and
  brings it back; 🔗 Join with the next ("the race shows in 3 pieces, can I merge them?"): one
  race, the later piece's result, the first piece's race win no longer counted, ✂️ Undo the join
  puts both back; today's race on the board (each rack kept with its race) reset: the board back
  to 0 - 0; a race won then the next rack: two races; a phone's width; no page errors.
  `node tests/probe_race_reset.js [shots]`. Which racks make a race (by raceId, or by the score
  kept with each older rack - Winner Stays' line, two races at once, a race stopped and a new one
  started, a rack edited or deleted since, pieces joined): tests/unit/day-races.test.js, in
  `npm test`.
- **probe_winning_shots.js** — 🏆 Winning shots of a recording (2026-11-12), its own server on 4309
  with a throwaway HOME, a 3-minute recording in two files and the scoreboard's games in the
  browser: the three games won while it ran, named with the race score and the time (2026-11-16)
  "winning shot Luc vs Bob-8-Ball-3-2-<date>-<time>" and so on, cut into Clips/ (30 s each), green
  in the list and on the timeline; one made before under its old name ("...-1-0") named again, its
  clip renamed with it; then the list is that day's winning shots, all of them, in the order won,
  ✕ Show every cue undoes it; pressed again, nothing made twice; 🎞 One video of the three and a
  cue of Luc's: one video in Highlights (95 s), in order, each with its caption ("Luc  3 – 2  Bob" /
  "8-Ball · Race to 4 · <time>" - the cue: the race as it stood then); the recording page's short
  list (its newest 12 of 17, "Show all 17") shows all the day's winning shots after 🏆 (2026-11-16:
  only the last race's 5 of 31 were showing), all of them checked; a recording with no game; One
  video's choices (🧊 3D scenes ☐ among them - tests/probe_one_video_3d.js), kept on this device.
  A ☐ on each recording, one 🏆 Winning shots above them (2026-12-21: "i need checkboxes instead of
  buttons for winning shots"); three recordings at once (☑ All): "🏆 5 winning shots from 3
  recordings ...", one bar for them all ("Win 4 of 5 · ... · recording 3 of 3"), one list in the
  order they were won across the recordings, all checked, 🎞 One video of the 5 in that order. No
  page errors. Needs ffmpeg.
  `node tests/probe_winning_shots.js [shots]`. Names and spans: tests/unit/winning-shots.test.js.
- **probe_one_video_music.js** — 🎵 One video's music (2026-12-21, the owner: "I would like to be able to
  add a sound track of my choice to the movie by uploading multiple files of music"), its own server on
  5253 (a throwaway HOME and TMPDIR): a recording whose sound is a 220 Hz tone, two songs that are tones
  (A 880 Hz, B 1760 Hz) and a file that isn't music. ＋ Add music with the three: B, A listed with their
  lengths, "can't play notes.mp3 - not added"; ↑ reorders; kept over a reload (IndexedDB); 🎞 One video:
  "🎵 With the music: Song A, Song B.", the songs sent first, the movie's sound measured by band (A
  first, B after 5 s, the table's tone ~10 dB under them, the music fading at the end); the songs gone
  from the server's temporary folder; Table sound off: no 220 Hz; ✕ both: the table's own sound. Needs
  ffmpeg. `node tests/probe_one_video_music.js [shots]`. The website's own (decoded and mixed in the
  browser, js/reel-worker.js): the last 🎞 step of tests/probe_rec_website.js.
- **test_shot_scan.js** — 🔍 the winning shot found in the recording itself (server/shot-scan.js,
  2026-11-28), in `npm test` (needs ffmpeg): made-up recordings of a green table - the table found
  each frame (its corners where drawn), the ball in at 5 s and its shot (the cue seen from 2 s, the
  cue ball hit at 4 s), no cue: a shot all the same, a hand carrying the ball in: nothing; 🎱
  (2026-12-05: "in the last video, the last shot got cut, again") the balls seen rolling - the white
  one from 4 s, not 🎥 the zoom at 6 s - and a ball in near the camera at 2.5 s, then a small ball
  rolling at the far end from 5 s to 7 s: the clip ends 2 s after it stopped (9 s), not after the
  ball in; the server's POST /api/rec/:id/scan (kept in scan.json under SCAN_VERSION 4, with the
  balls rolling) and its progress. What it saw, as shots: tests/unit/shot-scan.test.js - the
  shots, the hits, a far-end ball rolling seen as rolling where 🎥 the picture gliding and zooming,
  the table's far edge found further down for a moment, a ball run together with its shadow are
  not (each half - in the picture, on the table - needed), the table hidden only counting when the
  balls lay elsewhere after it; the clip never ending before the balls stopped:
  tests/unit/winning-shots.test.js. `node tests/test_shot_scan.js`.
- **probe_race_score.js** — the race score on the score cards and in the voice (2026-11-16: "when
  it is not a point game, I need to see the race score ... the voice should also tell the race
  score, except when it is a point based game"), its own file server on 4312, the number pad's
  voice on: Winner Stays, race to 3 - the cards RACE "0 / 3"; "Bob wins, 1 to 0", "Bob wins, 2 to
  0. Bob is on the hill", "Luc playing, 0 to 2" (no "0 points"), Luc's number "Luc wins, 1 to 2",
  "Bob wins the race, 3 to 2"; a game of 3 racks: the race big, "Racks: 1 / 3" small; Straight
  Pool: the points, as before; no page errors. `node tests/probe_race_score.js [shots]`.
- **probe_leaderboard_methods.js** — the Leaderboard's ways to pick the leader (2026-11-17: "keep
  the default as is but propose 3 great ways to motivate players that don't play as often"), its
  own file server on 4313: 7 nights of Reg v Mid, Ace 3 nights (8 of 9 v Reg), Low 2 nights, Ace
  and Low with 20 old games (rating established), New 3-0 v Reg (provisional) - ⭐ MVP score
  first and as before (no score on the rows, no note), Low's 30 balls in a row worth nothing (not
  in the formula, the row or 🧗 - 2026-11-18, "remove the "ball in a row" from the calculation");
  Last 30 Days, 📈 Performance: Ace first,
  the 4, New left off and named in "Not ranked yet, rating still provisional: New (3 of 20
  games)." (the user: "they should be onboarded already, same for all ratings"), the ❓ makeup;
  Teams: New "not counted for their team yet"; 🔟 Last 10 games: Ace "8½ / 10"; 🌙 Best 3 nights:
  Ace first, Low's "1 night not had yet"; kept after a reload; 📤 Share "Ranked by"; Last 7 Days;
  New at 20 games ranked; French; back to ⭐; no page errors. ❓ → 🧗 "How to climb & why here"
  (the user: "1- tell what that player needs to do to climb the ladder. 2- describe what games
  results and what player made this leader be in that position", every row): the beat-the-one-
  above and wins-in-a-row routes with the scores after, #1's "stays on top" (what #2 would need),
  MVP parts + results by opponent (→ what they add), performance's by opponent/best win/costliest
  loss, the last 10 games themselves, the best nights and who they were against, teams (no
  beating a team), ← Back to ❓, French. Races (2026-11-18, "there must be a better way for Chris
  to get up there"): Host 25 races to 7 won, Star 3 - Host's 🧗 gives "Win N races to 7 (7–2
  each, as usual)", one "Plain wins won't do it" line and the gap with what a race adds. `node tests/probe_leaderboard_methods.js [shots]`. The equations:
  tests/unit/leaderboard-methods.test.js, in `npm test`.
- **probe_leaderboard_report.js** — the Leaderboard's 📤 player report (2026-11-19: "share their
  position as a report that would explain in details and easy language what put them in that
  position and what they could do to ascend ... also in shorter what could be jeoparding their
  position ... a exportable document"), its own file server on 4318: Host 25 races to 7 won, Star
  3, Few 6 of 10 games - 📤 on every row; Host's preview (In short, the MVP parts biggest first, why
  ahead of Star, 👑 what a game / a race is worth, the tip, ⚠️ Star's quickest way past and the
  losses in a row); 📤 Share as PDF caught from a stubbed share sheet - file name, type, title, the
  xref, and macOS `sips` opens it; Star's climb; Few last ("Nobody is ranked below"), Bob's win rate
  "once the extra games are counted"; 📈 Performance, 🌙 Best 3 nights, no share sheet (saved),
  French. `node tests/probe_leaderboard_report.js [out dir]` (the PDF lands there). The PDF writer:
  tests/unit/pdf-images.test.js, in `npm test`.
- **probe_team_swap.js** — ⇄ a team's player switched from the board (2026-11-24: "if there is
  only one player standby, the stand player will take the spot of the seleced loser"), its own
  file server on 4331: a ⇄ per player on each team card; one standing by - in at once, on that
  team, the banner; two - the bench sheet, the one picked joins that team; team Winner Stays - the
  waiting team's players aren't counted as standing by. `node tests/probe_team_swap.js [shots]`.
- **probe_new_games.js** — two new games (2026-11-23: "reversed 8 ball a rack game, 38 points 9
  ball a point game default 38"), its own file server on 4330: both in the 🎱 Game sheet, Current
  Game, Games Rotation and tournament lists; Reversed 8-Ball - 1 rack, the board's title, a rack
  won and saved as 8ballreversed, the 8-Ball family's balls left (7 = a skunk); 38 Points 9-Ball -
  38 points filled in, + and −, the 38th point wins (saved to 38 points); a rotation of the two.
  `node tests/probe_new_games.js [shots]`. The voice names: tests/test_voice_parser.js.
- **probe_on_hill.js** — the ⛰️🔥 "On the hill" popup, back (2026-11-19: "i want the popup "on the
  hill" to be back in the app"), its own file server on 4327: race to 3 - none at rack 1; at rack
  2 the popup once the finger has lifted (not waiting for the banner's balls left), its message,
  the banner line too, gone after 5 s; a real tap on the other player's + goes through it (the
  popup gone, the rack in - the race won); the keypad's "1" "+" likewise; "Watch out!" closes it;
  Celebrations Off: the banner line only. `node tests/probe_on_hill.js [shots]`.
- **probe_merge.js** — merging another account's backup into the main one (2026-11-19: "test the
  merging capabilities when I merge a new session from another account into the main account,
  test if it is flawless and that the old data is preserved"), its own file server on 4325, two
  browser profiles: the other account's 👥 shared backup (exportedBy "Phone": a night both have,
  a new night with a new player and "bob" in lower case, a game in progress, a newer blank-ish
  contact) merged into MAIN - every old game still there, the new ones once, "bob" folded into
  Bob, the game in progress filed; contacts field by field (the newer nickname, MAIN's phone and
  email kept - also Bob's, which the other device had made a blank contact of its own); both saved
  lists; both notes of the shared night; "Old" still removed; MAIN's theme; everyone rated; the
  same file again changes nothing; "keep separate" makes "Bob (date)". `node tests/probe_merge.js`
  (PMC_SITE=<dir> for another build).
- **probe_history.js** — the Leaderboard's 📈 History (2026-11-19: "a historical graph with each
  player represented by a line ... "influencers" ... up and down graphic arrows of diferent colors
  ... multiple timelines dynamically ... a library of graph"), its own file server on 4322: 4
  nights (Ace beats Bob, Cid beats Bob, Bob wins two races to 3 against Ace, Dee v Cid) - one 🏆
  graph, a line and an end label per player, the ▲▼ legend; the races night's tooltip rows (Bob ▲
  from #3, won 2 races, passed Ace, Cid; Ace ▼ passed by Bob; Cid didn't play) and their arrows;
  📈 rating, 🎯 win % trend, ⚔️ head-to-head ("One-on-one: Ace 11 – 10 Bob"), 📅 activity; colours
  kept when a player's taken off; the table; a range preset and the bar dragged; ▶ replay at ⚡
  very fast (⏸ Pause, ▶ Resume, ⏹, the commentary kept); 🎙️ the commentator night by night (the
  early pace, a newcomer, "👑 … won 2 races", "Top-3 clash: Bob beats Ace 6–3"); 🎯 following
  Bob (his whole races night, his line the thick one, his timeline); 🔊 the voice (a stand-in
  speechSynthesis: each night's day and date first, every line said without emoji, "6 to 3",
  "number 1", the replay waiting for it;
  🔇 nothing said); the page staying put during a replay, the commentary a fixed bar, ✕; the
  detail levels (📰 headlines, 🔎 everything - everyone's night, the skunk), 🎙️ Earlier scrolling,
  😏 trash talk (lots / none); ✕ a graph; a reload; French. `node tests/probe_history.js [shots]` (PMC_SITE=<dir> to test another build). The
  influencers and ticks: tests/unit/history-charts.test.js, in `npm test`.
- **probe_features.js** — 🧩 Select App Features (called 🧩 Features until 2026-12-29; 2026-12-06, "a setting page that would remove features and keep
  only the bare minimum ... a default basic and the actual setup"; Basic from a usability test), its own
  file server on 4735, at 1368x738: nothing chosen is Full (no feature hidden, all 37 boxes ticked - ids
  `feature-<id>` - ☰ Menu with 🧩 Features in Settings, ⚙️ Quick settings as before); ☰ Menu › 🧩 Features
  opens the panel on the full page; 🌱 Basic saved and hiding all but Winner Stays, Fix a score, End night
  and Backup - the header down to ▶️ New game and ❓ Help (no empty box, no theme / language), every
  panel but 🧩 Features and Backup, 🔍 Show all, ☰ Menu (New game, End night, Features, Backup, Help),
  ⚙️ Quick settings (☰, ↩, ✏️ Fix a score, ▶️ New game, 🌙 Tonight, 👥, 🍺, 🧰 Full features, 🧩 Select App
  Features - the panel's name since 2026-12-29, opening it there and still Basic), the game sheet's extras, 👥
  Players' Individual / Teams and More… (Winner Stays kept), the help sections - nothing in the session
  changed; then two players added from 👥 Players: the race in the title a plain number, no number-pad
  badges or ⇄, a tap on the big number wins nothing, a + wins the rack (no balls-left question, no popup),
  ✏️ Fix a score opens; a voice sentence refused ("Voice Control is hidden"), "/" and "*" opening nothing;
  a third player at 8-Ball turns Winner Stays on; breaks & fouls switched on from the game sheet shows
  ("On in this session") until switched off; a reload keeps Basic; the 🏆 Tournaments box alone brings
  back only it (Custom, saved), unticked again Basic; 🧰 Full brings everything back with the session
  untouched; no sideways scroll at 1368x738 and 390x844; last, ⚙️ Quick settings › 🧰 Full features in Basic: one
  tap back to Full, ⚙️ closed, and no 🧰 left in ⚙️ or the ☰ Menu (2026-12-29, "when I choose basic, it is difficult
  to return to feature menu"); no page errors. `node tests/probe_features.js [screenshot dir]`.
- **probe_online_data.js** — ☁️ the online database, app side (2026-12-06, "in the full version, I would
  like the option to be using the DB or the local (default) ... all local data should be in the db,
  including imported data"), against the REAL accounts backend: it starts `node accounts/src/node/cli.ts
  --static <repo>` itself on 4950 (ONLINE_PORT; a SQLite file in a temp folder, development mode - the
  dev outbox confirms three accounts) and a plain file server on 4951 for "the Mac app". 🧩 ☁️ Online
  database in the Data group (on in Full, off in Basic); A's device with games, contacts, a 7 MB
  IndexedDB big value and an imported backup (Restore › Add), plus the Anthropic / Challonge / Drive
  secrets and the theme: #settings/online, ☰ Menu › Data, the sign-in links (?next= back here), a session
  created - its upload cut short by a reload after the first batch and finished by itself (what landed
  not sent again, no stray parts); on the server every synced key byte for byte, the big value in parts,
  the imported data, no secret, no device setting; B signs in from the panel, asks with the invite code
  ("waiting for approval"), is approved through the API, switches after a backup of his own data (none of
  it reaches the session) and gets the view-only line, no score buttons, a forced tap and a direct save
  refused, nothing pushed, no refusal loop; A scores, B sees it after a poll without a reload; two
  managers at once - the 409 path and the pull path (offline: the queue kept in the record, pushed when
  back) - both games kept and the race's wins added up; a note changed on both: the session's kept, C's
  copy listed under ☁️ and downloaded as a backup; back to 📱 On this device stops the syncing; 🔒
  managers-only documents: contacts and Recover Data copies up as `private:<key>` (the Challonge push
  records not at all, nor - since player recognition went, 2026-12-10 - the camera's old samples), B (a
  player) never gets them - not stored, in no answer his device got, "missing" by key - nor sends his own
  contacts, and fetches them once A makes him a manager; C (a manager) gets them all; an earlier build's
  session (them under their plain names): C's device moves them and deletes the old documents (the
  camera samples' and the push records' deleted, not moved), a player's device drops its old copy, a
  player no longer reads them; the Mac app: Online disabled ("needs poolmastercounter.com"); no page
  errors; (2026-12-07) the panel's 📐 look (1.1rem words, 44px+ buttons, the code's box sized to the
  23-character code with Join beside it - 390px too -, the request form's fields and button the same width,
  a Club a card as wide as its contents), ✉️ Request an invitation, 🔑 joining at once. 76 checks, ~3 min.
  `node tests/probe_online_data.js` (once: `cd accounts && npm ci`; NODE_PATH as above in a worktree).
- **probe_cloud_security.js** — 🔐 the online database attacked from the client side (2026-12-06, the
  security review: docs/security-review-2026-12-06-client.md), against the REAL accounts backend on 5020
  (CLOUD_SEC_PORT, this probe's ports 5020-5039). A hostile manager fills a session with hostile text in
  every field (names, history, notes, contacts, ratings, tournaments, leagues, player logs, the report
  archive and its numbers) plus documents named like device settings and `__proto__` at depth; a player
  walks 26 screens, a player's page, the 3D views and the 🎨 Colorful Report (today's and 🗂️ Past
  reports, each in its own tab): nothing runs, the report page has a nonce CSP, secrets and settings
  untouched; the same report from a restored backup file; a broken part manifest doesn't stop the sync
  nor a device joining; shapes that once stopped the app's start are left out, and one that still breaks
  a page (#tournament) gets the 🛟 way out (the fix comes in by itself, Try again, Back to this device);
  a lost write answer doesn't count a race win twice; CSV cells never start a formula; a player reads
  none of the managers-only documents (contacts, camera samples, Recover Data copies), the owner does
  (hostile contacts there no longer reach a player at all); PHASES=landing (2026-12-07): an invitation
  request's landing on /manage (a hostile player name, an address with ' and &, a hostile Club name) and ➕
  the contacts list - text only. PHASES=xss,dos,…
  runs some; PHASES=impact (opt-in) shows what the XSS was worth; PMC_SITE=<dir> serves another copy (the
  code before the fix: its checks fail). ~6 min. `node tests/probe_cloud_security.js`.
- **probe_clubs_app.js** — 🏛 Clubs part 2, the app's side (2026-12-07), against the real accounts backend
  (its own Node server on CLUBS_PORT, 5360 by default; a temp SQLite; the dev outbox): finished games posted
  with the device's clientId and the day session, a retry never a second game, a game waiting while the server
  can't be reached, ↩ Undo before (never sent) and after (voided), a take-back found by its time, a ✏️ winner
  change voided and sent again; the Current Session's Club line; ➕ Create new Club while in one (a clean start
  here, the old Club untouched online); adding players (automatic match by email and phone, a candidate picked
  in the dialog, a match in a Club the manager can't see, a new one, 🏛 Add from your Clubs); the Club
  Leaderboard from the server's numbers; a player's history across two Clubs with head-to-head, and only what
  the server returns; 💾 Restore → an import → /manage?import=<id>; a player's device posting nothing; no page
  errors. ~4 min. `node tests/probe_clubs_app.js`.
- **probe_activity.js** — 🔎 Activity that can be used to hunt, and renames that leave a trace (2026-12-09, the
  signed-in night test, findings A7 and A13), on /manage against the real accounts backend (port 5915 or
  ACTIVITY_PORT; 5900-5919): "Dennis (was Denis)" on the roster and the Club's Leaderboard after the owner's rename;
  Members' "3 games recorded"; lines that name their target ("Olive Owner renamed Denis → Dennis"); repeats grouped
  ("Manny Manager took 3 players off the roster" · show → each line names the player); filters by kind and by person;
  a 🚩 flag's link (/manage?club=&show=activity&kind=&actor=) opening the Activity filtered, the address cleaned; a
  manager renaming a played player told to ask the owner; no page errors. ~30 s. `node tests/probe_activity.js`.
- **probe_name_lookalikes.js** — 🔤 look-alike names refused, near ones asked about (2026-12-09, the signed-in night
  test: "Zое" - a Cyrillic о and е - next to "Zoe" at #3, "Zo" not finding it, "BigEd" accepted next to "Big Ed"; A8),
  against the real accounts backend (port 5920 or LOOKALIKES_PORT; 5920-5939): the server's 409 name_lookalike ("Zое
  looks like Zoe") and 400 mixed_scripts; /manage's ➕ Add a player saying both under the name, "Did you mean Big Ed?"
  (Use Big Ed: "on this roster already"; "Marc Andre" next to Marc-André - No, add: a new player); /admin's Club row
  "🚩 Look-alike player names tried 4 times (…): Manny Manager (2), Olive Owner (2)"; 👥 Every player's "Zo" finding an
  old "Zое" row put straight into the database; the board from the same server - ▶️ New game "BigEd" v Ana asked "Did
  you mean Big Ed?" (Use: nobody new), 👥 Players › Add refusing "Zое" and "Bobо" in words and asking about "Marc
  Andre"; no page errors. ~30 s. `node tests/probe_name_lookalikes.js [shots]` (once: `cd accounts && npm ci`).
- **probe_flags_admin.js** — 🚩 the super admin's one home (2026-12-09, the signed-in night test: flags that cried wolf,
  two admin pages with no links between them, a Club approved in one unconfirmed click), against the real accounts
  backend on 5880 (FLAGS_PORT, 5880-5899; CLUB_CREATION anyone, NEW_CLUB_RATINGS approval, EMAIL_PROVIDER log): /admin's
  Clubs show a waiting Club's “⏳ Waiting for approval”, its 🚩 flag pointing at who took back games he didn't record (his
  name a link to the Club's Activity filtered to it: /manage?club=…&show=activity&kind=voids&actor=…), the ✅ / ⏳ / 🚫
  drop list, ✅ Approve and 🗑 Delete…; 🚫 asks “Leave Raf Practice Room's N games out of every rating?” (Cancel changes
  nothing); ✅ Approve asks “Count Raf Practice Room's N games for every rating?”, then “✅ Approved by The Boss, …”; ✓
  Looked at it hides the flag (back with “Show the 🚩 flags already looked at”); 🗑 Delete…'s form; 🌐 All Clubs from
  /admin lands on /manage's All Clubs with the same guard; 🛡 Site admin in /manage's header and the board's 👤 My account
  for the super manager only; a member's role asks “Make Kim Starter a manager of Le Bar du Coin?”; 390px; no page
  errors. `node tests/probe_flags_admin.js [screenshot dir]` (once: `cd accounts && npm ci`; NODE_PATH as above in a
  worktree).
- **probe_player_identity.js** — 🔐 a player's identity on the pages (2026-12-09, the signed-in night test: a
  manager took over a player by moving her email to his sock puppet's address, and pulled players of other Clubs
  into his own), against the real accounts backend (port 5840 or IDENTITY_PORT; ports 5840-5859): a manager's change
  of a played player's email refused ("…Ask the owner."); the owner's change "waiting for confirmation at
  d***@example.com", confirmed from the link on verify-email?for=player, the Activity line naming the player with
  both addresses masked; "🔗 Is this you?" on the account page and a manager's "Yes, link them"; a player of another
  Club added by email and phone "⏳ Waiting for their Accept", accepted on her account page; "a player with this
  email exists - ask to add them?" accepted by that Club's owner on /manage; "Remove me from this roster"; 390px; no
  page errors. ~1 min. `node tests/probe_player_identity.js [shots]` (once: `cd accounts && npm ci`).
- **probe_admin_brakes.js** — 🚫 the super admin's brakes, a game starter's documents and the Club's door (2026-12-09,
  the signed-in night test), against the real accounts backend on 5860 (BRAKES_PORT, 5860-5879; CLUB_CREATION admins,
  NEW_CLUB_RATINGS approval, EMAIL_PROVIDER log): a 🎱 game starter's device runs a night in the super manager's Club -
  3 racks and a player added with 👋 Welcome New Player, every docs/write 200 and only the board's two documents, nothing
  waiting, its ratings kept on the device, the Club's untouched; its own playerStats write 403; 👋 step 2 on the
  starter's device asks for the name alone, on a device of its own the Starting rating box starts empty, 50 is refused,
  900 stays 900; ⏳ the super manager emailed when Raf's Club starts waiting (№, /manage#allCard, no name), his second
  409 club_waiting; /admin › Accounts: “Disable Raf Rider? They're signed out everywhere and their 2 Clubs stop
  counting.” - signed out, his password answered as a wrong one, both Clubs ⏳, his /manage off to sign in; 🚪 “New
  members by code need approval” ticked on /manage, Nia's code: “Your request to join Brakes Bar is waiting…”; the
  owner's 🆕 on the row, the request, 🆕 beside Members with “Nia New - Asked to join”, ✓ Seen; no email for it; no
  page errors. (A NOTE line lists the starter's refused players/candidates - the roster adds' own fix.)
  `node tests/probe_admin_brakes.js [screenshot dir]` (once: `cd accounts && npm ci`).
- **probe_tables.js** — 🎱 virtual tables, the board's owner, a rack scored twice and racks sent at once (2026-12-09,
  the owner: "they will get a virtual new pool table"; the signed-in night test's C1 and C4), two pages scoring at once
  against the real accounts backend (port 5940 or TABLES_PORT; ports 5940-5959): Olga's first rack goes at once (no
  6 s wait) and opens "🎱 Table 1" - the game carries its table and rack number -, her balls left follow as an update;
  Gus's same rack, scored offline, is refused as a duplicate and taken back ("Ann's rack was already scored on another
  device"), the Club holding it once; Gus's device sees "🎱 Olga Owner is scoring this table" (view only), a tap asks
  "Take over from Olga Owner?", 👀 Watch folds the banner, Take over makes him the scorer and Olga's device watches at
  its next sync; a merge that benched a player on each side keeps two seated; 🎱 Start another table: Table 2, a fresh
  board of its own, Ann refused there ("Ann is playing at Table 1 (Gus Starter's computer)"), Cy and Di sit, their rack
  carries Table 2; a rack waiting out a failure goes when the page is hidden, with fetch keepalive; /manage's "🎱 Tables
  now" with Free this player and Close this table, the Activity's 🎱 Tables; 🌙 End night's Done ends the table; no page
  errors. ~1 min. `node tests/probe_tables.js` (once: `cd accounts && npm ci`).
- **probe_host_game.js** — 📲 Host a game (2026-12-29, the owner: "let other logged in people from my club to be hosted by
  my main app in the website ... a scannable starting point for anyone wanting to join the game"; someone let in gets
  "another table"), against the real accounts backend (port 5960 or HOST_GAME_PORT; ports 5960-5979): Olga's ☰ Menu has
  📲 Host a game; on 🎯 Multi Tables it draws the QR code in the page (dark pixels on the canvas, no QR service) and the
  link <page>#host=<club>.<invite code> - the code, no dashes, in the #fragment; Kim (an account, not a member) opens it
  signed out: /signin?next=/index.html with nothing of the link in the address, back after signing in she joins with the
  code, her device switches to the Club, her 🎱 game-starter request is filed and her board says ⏳; Olga's board says
  "🙋 Kim Joiner asks to run a table — ✅ Let in · ✖ Not now" within the 15 s beat, ✅ makes Kim a game starter; Kim's board
  says ✅ within the beat, 🎱 Start your table opens Table 2, Cy and Di sit, her rack is in the Club on Table 2, Olga's
  🎯 Multi Tables lists it; Pat taps the link in an open page (a hash change, no load): asked, ✖ Not now reaches her board;
  Gus, a game starter already: "You can already start a table"; Zed, not in the Club, a wrong code: "This link isn't
  valid any more"; Stop hosting; no page errors. ~3 min. `node tests/probe_host_game.js` (once: `cd accounts && npm ci`).
- **probe_players_joining.js** — 🎱 players and joining (2026-12-09, the signed-in night test, E1-E8), against the real
  accounts backend on 6010 (PJ_PORT, 6000-6019; CLUB_CREATION anyone, NEW_CLUB_RATINGS counted, EMAIL_PROVIDER log): the
  invitation emails say the Club's №, the role in our words, "The owner of Club № …", what to do (a player: in at sign-in;
  a game starter: Accept), "Hello Zoe Watcher," - never the Club's name; /manage: an invitation hides "You're not in any
  Club yet"; 🎉 "You joined Le Bar du Coin as a player" once; a player's Club page - no storage line, "…not on this Club's
  player list - ask a manager…", Ask to be a 🎱 game starter / a manager, Leave says the games stay; asked, "⏳ Your
  request to be a 🎱 game starter is waiting" after a reload; the owner's "Wants to be a 🎱 game starter", Approve; the
  address she typed in full under "Invitations waiting"; a game starter asks to be a manager (202); the super manager's
  setup notice on /manage and /account, forgot-password prefilled; 👥 Every player as a table (Added by, No contact,
  a sort); Zoe's empty phone follows the new Club by itself, view only: the new 👀 line, "Waiting for a manager or 🎱 game
  starter…", the 🎉 card, no 🌙 / ⏹ / ✏️, ▶️ New game explains first; a race won on the Club's board: "🎉 You won! 🏆 Zoe
  won the race to 3 - 3–1", a rack "Ana +1"; the Leaderboard's "Not ranked yet - N games needed" with "Kayla · 1 game · 1
  win · N to go", the phone's compact header; 🚪 Sign out: "Signed out - this phone is back on its own scoreboard", 🔑
  Sign in in the corner; no page errors. `node tests/probe_players_joining.js` (once: `cd accounts && npm ci`).
- **probe_keyboard_shortcuts.js** — ⌨️ keyboard shortcuts (2026-12-28, the owner: "build for me a keyboard navigation using
  command-[key] or ctr=[key] ... a checkbox at the top menu to 'Show keyboard shorcuts' ... a printable help page ... for the
  tournament and league"; js/keys.js, js/app.js wireKeyboardShortcuts, shortcuts.html), on its own server on 5175: ⌃ Control
  on this Mac - ⌃P opens 👥 Players with the focus in the name box (a name + Enter still adds), again closes it from the box;
  ⌃G rests while typing, opens 🎱 Current game settings once out, ⌃P over it does nothing, ⌃G closes; ⌃M / ⌃Q / ⌃H / ⌃K toggle
  ☰ Menu, ⚙️ Quick settings, ❓ Help and Help's ⌨️ section (42 rows, the 🖨️ link); ⌃A Players on the Teams chip; ⌃C the full
  page with 📋 Current Session open at the top and focused, again folds; ⌃R 🔄 Games Rotations; ⌃2 / ⌃1 fold and unfold the
  parts, ⌃1 picks no player; ⌃S board ⇄ 🔍 Show all and ‹ Back on a page; ⌃W Winner Stays on (banner) / off; ⌃Z nothing while
  ↩ Undo is disabled, takes back the rack plain 1 + scored; the tournament page: ⌃T, ⌃N steps the setup, starts the
  tournament, then the first match ready, ⌃R focuses the live ＋, ⌃B the TV bracket (Escape leaves), ⌃P 💰 Payouts, ⌃M ⋯
  More, ⌃S back; the league page: ⌃L, ⌃F focus mode, ⌃A member box, ⌃R result form, ⌃N starts a table, ⌃L the live ＋, ⌃T 🧙
  Setup Tonight; the badges off by default, on with the ⚙️ box (⌃P, ⌃2, ☰ Menu's ⌃N, aria-keyshortcuts, kept across a
  reload, Help's box the same setting), the pages' own; 🧩 rotation and leagues hidden: no badge, no shortcut, no row on the
  page; a learned clicker on P doesn't start listening; AZERTY (CDP: "a" on KeyQ, "&" on Digit1); five languages; a phone
  shows no box; Windows (Win32): Alt+P, the badge Alt+P, ⌃P and Alt+Shift+P nothing; shortcuts.html in French (lang fr, 10
  groups, key caps, 🖨️ calls window.print, a print stylesheet), in English with Alt and hidden features (no League /
  recording / cues group, the Firefox line), Spanish, Tagalog, Cantonese; 📊 keyboard_shortcut with kind only; no page
  errors, no missing translation key. ~1 min. `node tests/probe_keyboard_shortcuts.js`
