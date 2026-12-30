# 📊 Analytics events - the catalogue

Every event Pool Master Counter sends to Google Analytics 4, when it fires, what each parameter means
and which values it can take. **This is the single source of truth for setting up Tag Manager and
GA4**: the JSON block at the end lists the same, for generating the Tag Manager import and the GA4
custom definitions, and `tests/unit/analytics-catalogue.test.js` checks it against the code (every event
name, every parameter) and against the tables here. The owner, 2026-12-07: *"i need you to generate
events for everything the app does, also custom events for wins, registrations, losses, the events need
to have a parameter that would le Analytic to know who win against who, I will need you to setup
Analytic with goals and custom events reporting"*.

How events travel: [`js/analytics.js`](../js/analytics.js) pushes each one to the page's `dataLayer` as
`{ event: "<name>", <parameter>: <value>, … }`. The site's Tag Manager container **GTM-TCHN9LWS** picks
it up and its GA4 event tag sends it to the GA4 property **G-NJD8BS0WKW** under the same name. (A
device can turn tracking off, or send to another `G-`/`GTM-` ID, in 💾 Backup & Restore › 📊 Usage
tracking - see [usage-tracking.md](usage-tracking.md).) A browser driven by a test sends nothing.

Where the events come from:

- **js/app.js** - the scoreboard: `trackGame` (a game saved), `trackAction` (everything else), and a
  watch on what the board is set to (`analyticsWatchSaved`: Winner Stays, the rotation, teams, the shot
  clock, the timed session, 📷 Camera tracking - however each was changed);
- **js/voice.js** - voice commands;
- **js/local-recorder.js** - 🎬 Record this session (the in-app recorder);
- **record.html** - the recording page; **js/cue-viewer.js** - 🎞️ Cues (cues.html) and the recording page;
- **js/analytics.js** itself - page views, clicks, setting changes, sign-ups and sign-ins (left by the
  account pages), script errors.

## The rules every event follows

- **Never a player's name, an email, a phone number, free text or the app's own ids.** A player appears
  only as a **player code**: `p` and 8 letters or digits (e.g. `pk3x9q2ma`), random, made on the
  device the first time that player is tracked, kept in that device's storage only (not in backups,
  not synced). The same player keeps the same code on that device, through a rename too. Two devices
  give the same player two different codes.
- The owner can read the codes on their own device: **💾 Backup & Restore › 📊 Usage tracking › Show
  player codes** lists every player with their code. That list is shown there only and never sent.
- Every value is a **code** (lower case, digits, `_`, `-`, `,`), a **number** or a **fixed word**.
  Several players in one parameter are comma-joined codes (`pk3x9q2ma,pz81mfe0c`), whole codes only,
  100 characters at most (GA4 keeps 100) - that is 10 players.
- A parameter with nothing in it is left out (GA4 shows `(not set)`): e.g. `duration_s` when the game
  has no time, `race_score` when a score couldn't be read.
- Event names are snake_case, a letter first, 40 characters at most. Parameter names too.
- An event is sent when the action **has happened** (the game saved, the backup written, the Club
  joined), not when its button is pressed. Button presses are the click events.
- Tracking never gets in the app's way: every call is guarded, and words that take working out are
  worked out inside the guard, only when the device sends anything.

## Parameters every event carries

Sent by `js/analytics.js` with every event (built-in GA4 parameters except `page` and `screen`):

| Parameter | Type | Values |
|---|---|---|
| `page` | text | the page: `index` / `play` (the scoreboard - its file, or its address on the website), `home` (the welcome page), `cues`, `record` |
| `screen` | text | `main` (the board), or the screen open: a page (`leaderboard`, `player`, `history`, `tournament`, `league`, `all-players`, `contact-sheet`, `graveyard`, `group-session`), `settings` or `settings-<panel>` (e.g. `settings-night-3d`), `menu` or `menu-<page>`, a sheet (`new-game`, `end-night`, `fix-score`, `game-settings`, `players`, `highlights`, `wizard`, `help`, `rules`, `voice-commands`, `quick-settings`, `tournament-payouts`, `league-wizard`, `welcome`) |
| `page_location` | text | the page's address with the screen's name after `#` - never the browser's own `#` part (a player's page has their name there) |
| `page_title` | text | `page`, or the screen's name |
| `page_referrer` | text | always empty |

User properties on every hit: `app_version` (the build, e.g. `20261207f`), `ui_language` (`english`,
`french`, `spanish`, `tagalog`, `cantonese`, or empty) - and, once this browser has really used the app (🙋
`app_used`, below), `user_ref` (this browser's own code: `u` and 8 letters or digits, random, kept in this
browser only - the same person on the same browser; never the app's ids), `user_type` (`new` - its first day
of real use is today - or `returning`), `use_days` (how many pool days it has been really used on) and
`first_use_month` (`2026-12`).

### Values used by several events

| Parameter | Type | Values |
|---|---|---|
| `game_type` | text | `8ball`, `8ballrotation`, `8ballpunishment`, `8ballreversed`, `9ball`, `9ball38`, `10ball`, `15ballrotation`, `straight`, `onepocket`, `snooker`, `custom` |
| `unit` | text | `rack`, `points`, `balls` |
| `target` | number | racks / points / balls to win one game (`1` for a one-rack game) |
| `mode` | text | `individual`, `teams` |
| `team` | text | `yes` (a team game), `no` |
| `rotating_teams` | text | `yes` (🔁 Rotating Teams on), `no` |
| `won_race` | text | `yes` (the game won a race), `no` |
| `skunk` | text | `yes`, `no` |
| `player_ref` | text | one player's code |
| `winner_ref`, `loser_ref`, `opponent_refs`, `winner_refs` | text | one code, or several comma-joined (a team, or several players beaten) |
| `player_alias`, `winner_alias`, `loser_alias`, `opponent_aliases`, `winner_aliases` | text | 🎭 the made-up name for each code beside it (`player_ref`'s, `winner_ref`'s...), from this device's country - `Giulia Romano`; several: `Giulia Romano, Marco Bianchi`, whole names, 100 characters at most. Never the player's own name, nor a word of a name the device knows; no two players the same on one device. Sent with every event that carries a code (when each of its codes has one) |
| `race_target` | number | a race's N (race to N) |
| `race_score` | text | numbers only, the winner's first: `5-3`; `5-3-2` with a third player or team |
| `players_count` | number | players in the game, list, field or night |
| `duration_s` | number | seconds |
| `count` | number | the event's own number (said in each row) |
| `games_played` | number | `1` on each game played on the device - a game saved (`match_result`), a league match played live (`league_match_recorded`, via `live`): GA4's **Games played** adds them up (on the Home page) |

## The events

### Games and play

| Event | When it fires | Parameters |
|---|---|---|
| `game_recorded` | a game is saved | `game_type`, `unit`, `target`, `mode`, `team`, `rotating_teams`, `via` (`board` - scored at the table, `fix` - put in afterwards with ✏️ Fix a score, `tournament` - a tournament match's rack) |
| `match_result` | a game is saved: **who beat whom** (one per game) | `games_played` (`1`), `winner_ref` (the winner's code, or the winners' - a team), `loser_ref` (the beaten players' codes), `winner_alias`, `loser_alias` (🎭 their made-up names), `players_count` (winners and losers), `duration_s` (the game's length, when known), `skunk` (when the game knows), `won_race`, `game_type`, `unit`, `target`, `mode`, `team`, `rotating_teams`, `via` (as `game_recorded`) |
| `player_win` | a game is saved: one per winner | `player_ref` (the winner's code), `opponent_refs` (the codes of the players they beat), `player_alias`, `opponent_aliases` (🎭 their made-up names), `opponents_count` (how many they beat), `won_race`, `game_type`, `unit`, `target`, `mode`, `team`, `rotating_teams`, `via` |
| `player_loss` | a game is saved: one per player beaten | `player_ref` (the loser's code), `winner_refs` (the codes of the players who beat them), `player_alias`, `winner_aliases` (🎭 their made-up names), `won_race`, `game_type`, `unit`, `target`, `mode`, `team`, `rotating_teams`, `via` |
| `race_won` | a saved game wins a race (race to N) | `winner_ref`, `loser_ref`, `winner_alias`, `loser_alias`, `race_target`, `race_score` (the race's final score), `game_type`, `team`, `via` |
| `game_started` | a new game is set going: ▶ New game, the setup wizard, Just a counter | `kind` (`quick`, `quick_no_names` - no names typed, `wizard`, `counter`), `players_count` (seated), `race_target` (`wizard` only), `game_type`, `unit`, `target`, `mode` (all but `counter`) |
| `session_started` | the scores start afresh - a new session of play | `via` (`new_game`, `race_won` - the next race after one was won, `race_stopped` - 🏁 a race ended early, `timed_end` - a timed session's time was up, `saved` / `skipped` - after the save-the-session question, `reset` - New session, `wizard` - 🧙 the Setup Wizard's Start, `game_changed` - another game or Teams asked to start a new race), `players_count`, `game_type`, `unit`, `target`, `mode` |
| `race_started` | a fresh race begins: a session starts with a race on, or 🏁 a second race for a newcomer | `via` (as `session_started`, or `second_race`), `choice` (`second_race` only: `now` - under way at once, `waiting` - once the newcomer sits down), `race_target`, `game_type`, `players_count` |
| `game_undone` | a saved game, or a won race, is taken back | `kind` (`game`, `race`), `via` (`board` - ↩ Undo or the history's undo, `banner` - the win banner's Undo, `race_screen` - the race-won screen) |
| `winner_changed` | the win banner gives the rack to the right player instead | `team` - a `game_recorded` for the right player follows |
| `score_fixed` | ✏️ Fix a score: a win added or taken back | `kind` (`plus`, `minus`), `team` - a `plus` also sends the game's `match_result` (via `fix`) |
| `rack_won_by_tap` | a rack won by tapping the player's number on the board | `game_type`, `unit`, `target`, `mode` |
| `balls_left_recorded` | balls left on the table put in after a win (the last value, one event a game) | `count` (balls left), `game_type`, `via` (`banner`, `race_screen`), `skunk` |
| `shot_clock_used` | the shot clock is switched on | `game_type`, `unit`, `target`, `mode` |
| `timed_session_started` | a timed session is switched on | `duration_s` (its length) |
| `timed_session_ended` | a timed session's time is up and it has a winner | `duration_s` (its length), `count` (the winner's wins), `team` |
| `practice_started` | Practice (not saved) is switched on | `game_type`, `unit`, `target`, `mode` |
| `winner_stays_on` | Winner Stays is switched on (any way: the checkbox, ⚙️ Game settings, voice, a quick game keeping it) | `players_count` (seated), `game_type`, `unit`, `target`, `mode` |
| `winner_stays_off` | Winner Stays is switched off | `players_count` (seated), `game_type`, `unit`, `target`, `mode` |

### Real use

The owner, 2026-12-28: *"i need to be able in Google analytics to see if someone has actuallly used the app and
what was the use of it. (tourney, race to, simgle game, bar mode ect) i need to be able to know if these are from
the same user or a new user but also add tags for the actual use of the app, not just page visit"*. A page visit
isn't use; this is: sent by `js/analytics.js` (`used`) the first time each kind of use happens on a pool day (5
a.m. to 5 a.m.) in this browser - so its count is "days each kind was used", and its users are the people who
really used the app. Who: GA4's own user (this browser), and the user properties above.

| Event | When it fires | Parameters |
|---|---|---|
| `app_used` | the first time today each kind of real use happens: a game saved (each kind it is), a league match put in, a recording started | `use_kind` (a game saved - what it was: `single_game` (a race to 1), `race` (a race to N), `points` (a points or balls game), `tournament` (a tournament's match); and what the board was set to: `winner_stays`, `bar` (🍺 the bar board), `teams`, `rotating_teams`, `club` (a Club's night), `camera` (📷 camera tracking on); `league` - a league match put in; `recording` - 🎬 a recording started), `new_user` (`yes` - this browser's first day of real use - or `no`), `use_day` (which day of real use this is: `1` the first, `2`, `3`…), `game_type`, `race_target` (`race` only), `via` (a game: as `game_recorded`; a league match: as `league_match_recorded`; a recording: `computer`, `website`) |

### Players and rosters

| Event | When it fires | Parameters |
|---|---|---|
| `player_added` | a player joins the roster | `player_ref`, `player_alias`, `players_now` (how many on the roster now) |
| `player_removed` | a player is taken off the roster | `player_ref`, `player_alias`, `players_now` |
| `player_renamed` | a player's name is changed (their code stays theirs) | `player_ref`, `player_alias` (🎭 a new one when the new name clashes with it) |
| `roster_loaded` | a saved player list is loaded | `kind` (`list`, `quick_counter`), `players_count` (on the list), `count` (players added; `list` only) |
| `teams_set` | teams are made, or their number changes (Teams on) | `count` (teams), `rotating_teams` |
| `rotation_set` | the game rotation is switched on or off | `choice` (`on`, `off`), `count` (games in the lineup) |
| `player_seat_swapped` | someone from the bench takes a seat (⇄) | `mode`, `choice` (`newcomer` - new to a race in progress, `regular`) |
| `player_renamed_on_board` | ✏️ a name typed over on the board renames that player (2026-12-08) | `choice` (`placeholder` - a "Player 1"-style seat, `regular` - someone with nothing on record yet) |

### Sessions and nights

| Event | When it fires | Parameters |
|---|---|---|
| `night_ended` | 🌙 End night is opened (tonight's standings shown) | `count` (games tonight), `players_count` |
| `day_report_shared` | the day report goes out - never to whom | `method` (`copy`, `email`, `sms`, `share`, `csv`, `pdf` - printed, `image` - the colourful report, `club_email` - 🏛 Email the Club: the server's results email, `club_sms` - 🏛 Text the Club: from this phone), `via` (`day_report`, `end_night` - its 📤, `image` or `share`, `league_report` - the League page's 📤 Night report), `kind` (`day_report` only: `text`, `attachments` - the backup or the picture attached) |
| `report_archived` | tonight's report goes into the Report Archive for the first time | `players_count` |
| `player_report_shared` | 📤 a player's report PDF is made | `method` (`pdf`) |
| `night_3d_shared` | 🧊 the night in 3D: its picture or video saved or shared | `kind` (`picture`, `video`), `choice` (the view: `map`, `braid`) |

### Competition

| Event | When it fires | Parameters |
|---|---|---|
| `tournament_created` | a tournament is set up (its bracket made) | `kind` (the format: `single`, `double`, `roundrobin`, `swiss`, `chips`), `players_count` (entrants), `game_type`, `race_target`, `count` (tables) |
| `tournament_started` | its first match begins | `kind`, `players_count` |
| `tournament_match_recorded` | a tournament match's result goes in | `kind`, `winner_ref`, `loser_ref` (a team entrant: its players, each), `winner_alias`, `loser_alias`, `via` (`played`, `walkover`), `race_score` (`played` only), `game_type` |
| `tournament_finished` | the tournament has its champion | `kind`, `players_count`, `game_type`, `winner_ref` (the champion's code(s) - a Round Robin tie: every champion's), `winner_alias` |
| `payouts_calculated` | 💰 Payouts: the money changed, once per visit to the sheet, with a prize pool | `players_count` (the field), `count` (places paid), `kind` (`before` - before the end, `final`) |
| `league_created` | a league is created | `kind` (the handicap system: `apa`, `bca`, `vnba`, `tap`), `choice` (the format: `apa8ball`, `apa9ball`) |
| `league_match_recorded` | a league match is recorded on this device | `kind` (the handicap system), `via` (`live`, `typed`, `forfeit`, `noshow`), `games_played` (`1`, `live` only - played here), `winner_ref`, `loser_ref`, `winner_alias`, `loser_alias`, `race_score` |
| `challonge_pushed` | results pushed to Challonge | `kind` (`day`, `tournament`, `race`), `count` (scores pushed) |

### Stats and screens

Screens are `page_view`s by name (`screen`). These add what a page view can't say:

| Event | When it fires | Parameters |
|---|---|---|
| `leaderboard_opened` | the Leaderboard opens | `method` (how it ranks: `mvp`, `performance`, `last10`, `best_nights`) |
| `leaderboard_method_set` | the Leaderboard's ranking method is changed | `method` |
| `player_page_opened` | a player's 📊 page opens (`page_view` says only `player`) | `player_ref`, `player_alias` |
| `history_replayed` | 📈 History's ▶ replay starts | - |

The 3D night view is a panel: its opening is the `page_view` with `screen` `settings-night-3d` (no
event of its own).

### Video and camera

| Event | When it fires | Parameters |
|---|---|---|
| `camera_connected` | the camera starts: on this device, or the first camera phone through the computer's relay | `kind` (`same_device`, `phone`), `count` (phones; `phone` only) |
| `camera_disconnected` | the camera stops / the last phone goes | `kind` (`same_device`, `phone`) |
| `recognition_on` | 📷 Camera tracking is switched on (by hand, the camera wizard, or a new recording) - the name is from when it was "Camera player recognition" (removed 2026-12-10) | - |
| `recognition_off` | 📷 Camera tracking is switched off | - |
| `recording_started` | a recording starts | `via` (`computer` - record.html with the Mac's server, `website` - record.html on the website, `app` - 🎬 Record this session), `kind` (`mp4`, `webm` on record.html; `full`, `highlights` in the app) |
| `recording_paused` | ⏸ the recording is paused (record.html) | `duration_s` (recorded so far) |
| `recording_stopped` | the recording stops | `via` (as `recording_started`), `duration_s` (its length) |
| `cue_marked` | a ⭐ cue is marked, or 🎯 Auto cue keeps a shot | `kind` (`manual`, `auto`), `via` (`button`, `key`, `scoreboard`, `voice`, `siri`) |
| `auto_cue_on` | 🎯 Auto cue starts looking for a shot | `via` (as `cue_marked`) |
| `highlights_made` | 🎬 Highlights: the reel is made | `count` (clips), `method` (`server`, `device`), `kind` (`night`, `player`) |
| `one_video_made` | 🎞 One video is made (🎞️ Cues) | `count` (clips), `duration_s` (its length), `kind` (`clips`, `with_3d`), `via` (`computer`, `website`) |
| `shot_scan_run` | 🔍 the recording was looked at for the balls that won the games | `kind` (`winning_shots`, `one_video`), `count` (wins looked at), `duration_s` (how long it took) |

### Voice

| Event | When it fires | Parameters |
|---|---|---|
| `voice_command` | a sentence is heard (hold-to-talk) or comes from Siri - **never what was said** | `kind` (what it was: `win`, `undo`, `score`, `points`, `versus`, `game`, `race`, `target`, `race_or_target`, `session`, `add_players`, `set_playing`, `balls_left`, `shot_extension`, `shot_clock_reset`, `confirm_win`, `answer`, `qscore`, `rotation_set`, `rotation_add`, `rotation_remove`, `rotation_clear`, `rotation_mode`, `rotation_every`, `rec_mark`, `rec_finish`, `rec_auto`, `help`; `not_understood`, `error` - e.g. a name nobody knows), `via` (`microphone`, `siri`), `choice` (`done`, `refused`) |
| `audio_score_on` | 🔊 Audio Score (the voice reading the score) is switched on | - |
| `audio_score_off` | 🔊 Audio Score is switched off | - |

### Data

| Event | When it fires | Parameters |
|---|---|---|
| `backup_made` | a backup is written | `method` (`file` - a download, `drive` - Google Drive, `share` - the share sheet) |
| `restore_done` | a backup is taken in | `method` (`merge` - added to what's here, `fresh` - a device with nothing yet, `replace`), `kind` (`replace` only: `everything`, `players_only`) |
| `reset_done` | a reset, once confirmed (its undo snapshot kept) | `kind` (`today_stats` - today's games: a reset, a race reset, or a session not saved; `all_ratings`, `all_player_stats`, `roster_lists`, `tournament`, `player_stats` - one player's; `everything` - the full reset) |
| `features_preset` | 🧩 Features: a preset picked, or the boxes now make another one | `kind` (`basic`, `tournament`, `league`, `full`, `custom`) |

Language and theme changes are `setting_change` (`control` `language-select` / `theme-select`, `choice`
the code); a single feature box is `setting_change` with `control` `feature-<id>`.

### Online Clubs (☁️ Where your data lives)

Never a Club's name or code, a manager's address or a typed name.

| Event | When it fires | Parameters |
|---|---|---|
| `club_created` | a Club is created and this device works from it | `via` (`device_data` - from this device's own data, `online_mode_on` follows; `fresh` - a clean new Club made while working from another, Clubs part 2) |
| `club_joined` | 🔑 joined with an invite code | - |
| `club_invite_requested` | ✉️ an invitation requested from a manager | - |
| `club_switched` | this device moves from one Club to another | `choice` (`backup_first`, `no_backup`) |
| `club_left` | 🚪 a Club left | - |
| `online_mode_on` | this device starts working from a Club (from its own data) | `via` (`created`, `used`), `choice` (`used` only: `backup_first`, `no_backup`) |
| `online_mode_off` | 📱 back to this device's own data | - |
| `sync_conflict` | two devices changed the same thing (a copy was kept) | - |
| `club_game_sent` | 🏛 a finished game reached the Club's database (Clubs part 2: a manager's device, once the server has it) | `choice` (`stored`, `duplicate` - it was there already: a retry, `duplicate_refused` - 🎱 another device scored that rack first: taken back here) |
| `night_closed` | 🌙 a night closed on the board - its games filed in the players' stats, the board back to 0–0 (2026-12-09, the owner: "if I don't use the app for 8 hours, no event, consider the day done") | `via` (`idle` - 8 hours with nothing played, `end_night` - 🌙 End night's Close the night, `closed` - the Club's Close the night) |
| `club_game_voided` | 🏛 a game taken back here (undo, ✏️ −, 🗑, a session not saved) was voided in the Club's database - or, past what this device's role may take back alone, asked of a manager or the owner (2026-12-09, A3/A4) | `choice` (`asked` - waiting for a manager's or the owner's OK; absent when voided at once) |
| `club_game_updated` | ✏️ a game's balls left and skunk, typed in after it went, reached the Club's database (2026-12-09, C4) | - |
| `club_table_opened` | 🎱 this device scores a table of its own in its Club (2026-12-09) | `choice` (`first` - its first seat or rack of the night, `another` - 🎱 Start another table) |
| `club_table_watch` | 👀 this device watches a table another device scores | `choice` (`other` - another table, picked in 🎯 Multi Tables) |
| `club_table_taken_over` | 🎱 "Take over from Gus?" answered yes: this device scores that table now | - |
| `club_table_refused` | 🎱 a player seated here is Playing at another table: put back on Standby | - |
| `host_game_started` | 📲 Host a game turned on: the Club's QR code and link shown (2026-12-29) | - |
| `host_game_stopped` | 📲 Stop hosting | - |
| `host_game_shared` | 📲 the host's link copied or shared | `choice` (`copy`, `share`) |
| `host_request_answered` | 📲 the host answered someone asking to run a table | `choice` (`let_in`, `not_now`), `kind` (`join` - let into the Club as a 🎱 game starter, `starter` - made a game starter) |
| `host_link_opened` | 📲 a host's link opened on this device (the address's #host part - never its contents) | - |
| `host_link_result` | 📲 where the link's flow got to | `choice` (`signin` - sent to sign in first, `joined` - in the Club with the code, `asked` - the request filed, `let_in`, `already` - could start a table before, `denied`, `bad_code`, `full`, `rate_limited`, `error`) |
| `club_player_added` | 🏛 a player went onto the Club's roster | `choice` (`new`, `existing` - picked among the server's candidates or from another Club, `auto` - the same email and phone), `via` (`added` - typed in, `picked` - a candidate picked, `list` - come onto the board another way, `other_club` - 🏛 Add from your Clubs, `game` - with their first game, `shared` - 📇 Contact sheet › 🏛 Share with a Club, onto another of my Clubs) |
| `club_import_uploaded` | 🏛 a backup brought into the online database (an import, merged on /manage) | `count` (the games staged) |

### Accounts

The account pages (sign up, sign in, confirm, password pages, 👤 Your account, /manage, /admin) **load
no analytics** - passwords are typed there. When a sign-up, a confirmation or a sign-in works there,
[`js/account-client.js`](../js/account-client.js) leaves a note in the browser's storage
(`poolMasterCounter.analyticsPending.v1`: only which one and when). The next page that has analytics -
the scoreboard (/play), the welcome page, 🎞️ Cues or the recording page - sends the event once, right
after its page view, and removes the note: a reload, or another tab, sends nothing again. A note older
than a week is dropped; a device with tracking off drops it unsent. The note is in the browser's
storage, not the tab's, because the confirmation link opens in a new tab from the email.

| Event | When it fires | Parameters |
|---|---|---|
| `sign_up` | an account was created (GA4 recommended event) | `method` (`email`) |
| `email_confirmed` | an email address was confirmed | - |
| `login` | a sign-in worked (GA4 recommended event) | `method` (`email`) |

No email, user id or account id in any of them.

### Errors

| Event | When it fires | Parameters |
|---|---|---|
| `app_error` | something went wrong that's worth knowing - never the error's words | `kind` (`storage_full` - the browser's storage is full, `save_failed` - another refusal to save, `sync_failed` - the Club's syncing stopped on an error, `cloud_full` - the Club's space is full, `script_error` - an error in the site's own code nobody caught). Once per page per kind (`sync_failed`: each time it starts failing) |

### Page views, clicks and settings

| Event | When it fires | Parameters |
|---|---|---|
| `page_view` | **once per page opened** (with the screen its address opens), then each screen opened | - |
| `click_<id>` | a button, link, tab or menu item with an id or menu key is used: `click_` and its id without `btn-` (e.g. `click_board_menu`, `click_usage_codes`), or `click_menu_` and its menu key (`click_menu_new_game`) | `control` (its id, or `menu:` and its key), `area` (the panel, page or sheet round it), `opening` (a toggle: `yes` - opening, `no` - closing) |
| `ui_click` | the same for controls the code makes without an id (chips, rows - numbered ids too) | `control` (`<class>@<area>`, `words:<key>` or `radio:<name>`), `area`, `opening` |
| `setting_change` | a checkbox, a choice or a slider changes | `control`, `area`, `choice` (only a code: `on`/`off`, a theme, a language, a game, a number) |
| `keyboard_shortcut` | ⌨️ a keyboard shortcut runs (⌃ on Apple, Alt elsewhere - js/keys.js) | `kind` (the shortcut's id: `help`, `keys`, `board`, `menu`, `quick`, `players`, `teams`, `winner_stays`, `session`, `rotation`, `new_game`, `undo`, `fix_score`, `game`, `end_night`, `voice`, `zone_menu`, `zone_settings`, `zone_post`, `day_report`, `history`, `features`, `leaderboard`, `tournament`, `league`; the tournament page's `t_next`, `t_result`, `t_next_up`, `t_bracket`, `t_payouts`, `t_late`, `t_withdraw`, `t_more`, `t_walk_in`; the league page's `l_next`, `l_result`, `l_live`, `l_week`, `l_report`, `l_tonight`, `l_focus`, `l_member`) |
| `context_menu_opened` | 🖱️ the right-click / two-finger-tap menu opens (js/context-menu.js; an item picked is a `click_<id>` of its own - `click_ctx_card_switch`) | `kind` (what it opened on: `card`, `board`, `player_row`, `leaderboard_row`, `not_ranked`, `team_run`, `player_page`, `player_h2h` / `player_team` / `player_game` / `player_session` - a player's page, its Head-to-Head, Teams, game and saved-night rows, `all_players_card` - a card on 📊 All Players, `contact_row` - a row of the 📇 Contact sheet, `recent_game`, `next_up`, `win_banner`, `undo`, `rotation`, `game`, `end_night`, `clock`), `via` (`mouse` - a right click or a trackpad's two-finger click, `touch` - a two-finger tap, `keyboard` - Shift+F10 or the menu key) |

## Why there were two page views, and what fixed it

On the live site two `page_view` hits reached GA4 for each page (`/` and `/play`), with gtag.js directly
and through Tag Manager. One was the app's own; the other was **Google's own**, sent by the Google tag as
it loaded - with the document's title and its address, no `page` or `screen`.

The cause, in `js/analytics.js`: it turned Google's own page view off only in its `gtag('config', …)`
(`send_page_view: false`), and through Tag Manager left it to the container's Google tag, whose settings
say the same. The property's Google tag configures itself as it loads, with its setting **"Ignore
duplicate instances of on-page configuration"** on, so both are dropped as duplicates: the
`send_page_view: false` with them, and `allow_ad_personalization_signals: false` too (`npa=0` in the
hits). Measured with the real tags, collect requests captured and never sent (2026-12-07): a bare page
with `gtag('config', 'G-NJD8BS0WKW', { send_page_view: false })` sends a page view; the same page with
`gtag('set', { send_page_view: false })` before it sends none. The app's code before the fix: two page
views on `/` and on `/play`, three on `/play#leaderboard`.

The fix, in `js/analytics.js` (`start`): `gtag("set", { send_page_view: false, allow_google_signals:
false, allow_ad_personalization_signals: false })` is pushed before gtm.js / gtag.js load - a `set` is
never dropped. Measured with the real container afterwards: one `page_view` per page, `npa=1`.

A second cause, in the app itself: an address that opens a screen as the page starts (`/play#leaderboard`)
sent `page_view` "main" and then "leaderboard". The page's own page view now waits for the scoreboard's
start to open the screen (`PMCAnalytics.holdLoadView`, 5 s at most): one `page_view`, with `screen`
`leaderboard`.

`tests/probe_analytics.js` checks both: the `set` before gtm.js, one `page_view` for the scoreboard, for
`index.html#leaderboard` and for the welcome page.

## Tag Manager (GTM-TCHN9LWS): what to change

The container as published on 2026-12-07 has one GA4 event tag (`{{Event}}` as its name, 19 event
parameters, 2 user properties) on a trigger that matches
`^(page_view|ui_click|click_[a-z0-9_]+|setting_change|game_recorded|player_win|player_loss|player_added)$`,
and a Google tag on Initialization. To take the new events:

1. **The trigger** of the GA4 event tag: Custom Event, **Event name matches RegEx
   `^[a-z][a-z0-9_]{0,39}$`**. It matches every event here, and never Tag Manager's own (`gtm.js`,
   `gtm.dom`, `gtm.load`, `gtm.scrollDepth` - they have a dot). A list of names would need updating with
   every new event.
2. **A Data Layer Variable** (version 2, no default value) for each new parameter: `opponent_refs`,
   `opponents_count`, `winner_refs`, `winner_ref`, `loser_ref`, `players_count`, `duration_s`, `skunk`,
   `race_target`, `race_score`, `method`, `kind`, `count`.
3. **The GA4 event tag's Event Parameters**: add each of those 13, name = the parameter, value = its
   variable. That makes 32 (the most one event carries is 18; GA4 takes 25; an undefined one isn't sent).
4. **The Google tag**: keep `send_page_view` false, `allow_google_signals` false,
   `allow_ad_personalization_signals` false. The page now sets them too.
5. Preview with the scoreboard open (and an ID on), play a rack: `match_result`, `player_win`,
   `player_loss` should fire the GA4 event tag with `winner_ref` / `loser_ref`. Then Submit.

`js/analytics.js` clears every event's own parameters between pushes (its `OWN` list - the 27 names in
"Every parameter" below, all but the common ones), so one event never carries another's values.

**2026-12-28 - 🙋 `app_used` (version 4):** 7 more Data Layer Variables (version 2, no default) - `use_kind`,
`new_user`, `use_day` in the GA4 event tag's **Event Parameters** (35 now), and `user_ref`, `user_type`,
`use_days`, `first_use_month` in its **User Properties** (6 now: `js/analytics.js` pushes them to the dataLayer -
with Tag Manager's start, and again as they change - so every hit after carries them). The trigger already takes
`app_used`. `docs/gtm/pool-master-counter-gtm-import.json` has all of it: Admin › Import Container, Merge,
**Overwrite** conflicting tags, triggers and variables (Rename would keep the old GA4 event tag beside the new one
and send every event twice) - the preview reads 7 Added, 1 Modified (the GA4 event tag), 0 Deleted; then Submit.
**Published 2026-12-28 4:28 PM** (version 4); the served gtm.js carries all 7 names. The 7 custom dimensions below
are made in GA4 the same day. `app_used` can only be starred as a key event once GA4 lists it under Admin › Events
› Recent events.

**2026-12-28 - 🎭 made-up names (version 5):** 5 more Data Layer Variables (version 2, no default) - `player_alias`,
`winner_alias`, `loser_alias`, `opponent_aliases`, `winner_aliases` - in the GA4 event tag's **Event Parameters**
(40 now; the most one event carries is 20, `match_result`, with the common ones - GA4 takes 25). Imported as version 4 was (Merge, Overwrite): 5
Added, 1 Modified. **Published 2026-12-28 6:34 PM** (version 5), and the 5 event-scoped custom dimensions below made
in GA4 the same day - named without brackets or dashes (GA4 takes letters, digits, spaces and _ only): Player fake
name, Winner fake name, Loser fake name, Opponents fake names, Winners fake names.

**2026-12-28 - 🎱 Games played (version 6):** 1 more Data Layer Variable, `games_played`, in the GA4 event tag's
Event Parameters (41 now), and the custom metric **Games played** (standard) in GA4 - on the Home page's card, so
it says whether anyone has used the app for a game (the owner: "I need to have in the home page the stats if
anyone had used the app for a game"). **Published 2026-12-28 7:11 PM**; the metric made the same day, and the Home
page's card set to Active users · Games played · New users · Key events (each figure's ▾ picks it; GA4 keeps it).

**Saved exploration (2026-12-28): "Who beat whom, wins and real use"** (Explore), Last 28 days, three tabs - *Who
beat whom* (rows Winner fake name, columns Loser fake name, Event count, Event name = `match_result`), *Wins and
losses* (rows Player fake name, columns Event name, Event name matches `player_win|player_loss`), *What it's used
for* (rows Use, columns New user, Event count and Total users, Event name matches `app_used`). Games sent before
the fake names show as "(not set)".

## GA4 (G-NJD8BS0WKW): what to set up

### Data stream settings

- **Enhanced measurement: off** (it is on: scroll, outbound clicks, site search, form interactions, video,
  file downloads and history page views are all switched on in the served tag). The app sends its own page
  views and clicks; Google's own `scroll`, `click`... events carry the document's title and none of the
  app's parameters.
- **Configure tag settings › Show more › Manage automatic event detection / User-provided data
  collection: automatic detection off.** The served tag has automatic detection of emails, phone numbers
  and addresses on. The scoreboard has contact fields (emails, phones), and the owner's rule is no email in
  analytics.
- **"Ignore duplicate instances of on-page configuration"** may stay on (the page's `set` covers it), or
  be turned off.

### Every parameter: custom dimensions and metrics

38 event-scoped custom definitions (32 dimensions, 6 metrics) and 6 user-scoped dimensions - within GA4's
50 event-scoped dimensions, 25 user-scoped dimensions and 50 metrics. Names are reused across events
(`kind`, `via`, `choice`, `method`, `count`) instead of one per event. The common parameters `page_location`,
`page_title` and `page_referrer` are GA4's own (no custom definition).

| Parameter | Register as | Display name | What it is |
|---|---|---|---|
| `page` | dimension (event) | Page | which page: index/play, home, cues, record |
| `screen` | dimension (event) | Screen | the screen open |
| `control` | dimension (event) | Control | the button or setting used |
| `area` | dimension (event) | Area | the panel or page round it |
| `opening` | dimension (event) | Opening | a toggle opened (`yes`) or closed |
| `choice` | dimension (event) | Choice | a setting's value, or an event's choice |
| `game_type` | dimension (event) | Game type | the game |
| `unit` | dimension (event) | Game unit | rack / points / balls |
| `target` | dimension (event) | Game target | a game's target (a number, as a dimension: 1, 5, 100) |
| `team` | dimension (event) | Team game | yes / no |
| `rotating_teams` | dimension (event) | Rotating teams | yes / no |
| `via` | dimension (event) | Via | how or where it happened |
| `mode` | dimension (event) | Mode | individual / teams |
| `player_ref` | dimension (event) | Player | a player's code |
| `won_race` | dimension (event) | Won a race | yes / no |
| `opponent_refs` | dimension (event) | Opponents | the codes a winner beat |
| `winner_refs` | dimension (event) | Winners | the codes a loser lost to |
| `winner_ref` | dimension (event) | Winner | the winner's code(s) |
| `loser_ref` | dimension (event) | Loser | the loser's code(s) |
| `player_alias` | dimension (event) | Player fake name | 🎭 the player's made-up name, from the device's country |
| `winner_alias` | dimension (event) | Winner fake name | 🎭 the winner's made-up name(s) |
| `loser_alias` | dimension (event) | Loser fake name | 🎭 the loser's made-up name(s) |
| `opponent_aliases` | dimension (event) | Opponents fake names | 🎭 the made-up names of the players a winner beat |
| `winner_aliases` | dimension (event) | Winners fake names | 🎭 the made-up names of the players a loser lost to |
| `skunk` | dimension (event) | Skunk | yes / no |
| `race_target` | dimension (event) | Race to | a race's N (a number, as a dimension) |
| `race_score` | dimension (event) | Race score | "5-3" |
| `method` | dimension (event) | Method | how: email, file, drive, merge, a ranking method… |
| `kind` | dimension (event) | Kind | what kind: a format, a reset, a voice command… |
| `use_kind` | dimension (event) | Use | 🙋 what the app was really used for: single_game, race, tournament, bar… |
| `new_user` | dimension (event) | New user | 🙋 yes: the browser's first day of real use |
| `use_day` | dimension (event) | Day of use | 🙋 which day of real use: 1, 2, 3… (a number, as a dimension) |
| `players_count` | metric (standard) | Players | players in the game, list, field or night |
| `players_now` | metric (standard) | Players on roster | the roster's size after a change |
| `opponents_count` | metric (standard) | Opponents beaten | players a winner beat in one game |
| `duration_s` | metric (seconds) | Duration | a game's, recording's, video's or timed session's length |
| `games_played` | metric (standard) | Games played | 🎱 games played: 1 for each game saved and each league match played live - the Home page's count |
| `count` | metric (standard) | Count | the event's own number: balls left, teams, places paid, clips, games tonight, scores pushed… |
| `app_version` | dimension (user) | App version | the build |
| `ui_language` | dimension (user) | Language | the app's language |
| `user_ref` | dimension (user) | User | 🙋 the browser's own random code - the same person on the same browser |
| `user_type` | dimension (user) | User type | 🙋 new (first day of real use) / returning |
| `use_days` | dimension (user) | Days of use | 🙋 days of real use so far |
| `first_use_month` | dimension (user) | First use | 🙋 the month of the first real use |

`player_ref`, `winner_ref` and `loser_ref` - and their 🎭 made-up names - have many values. Standard reports group
the rare ones as "(other)", so read them in **Explore**. Two devices may give two players the same made-up name
(one device never does): the code beside it tells them apart.

### Key events (goals) - recommended

| Key event | Why |
|---|---|
| `app_used` | 🙋 someone really used the app (not just a visit) - by `use_kind`, new or returning |
| `sign_up` | an account made - a registration |
| `email_confirmed` | the account confirmed - the sign-up finished |
| `game_started` | someone started playing (the main activation) |
| `match_result` | a game was played to the end and saved - the core use |
| `race_won` | a whole race played out |
| `tournament_finished` | a tournament run to its champion |
| `club_created` | an online Club made (the full version's online data) |
| `club_joined` | a player joined a Club |

`login`, `backup_made` and `recording_started` can be added if sign-ins, backups or recording matter as
goals. GA4 allows 30.

### Reports and explorations

- **Who beat whom** (Explore › Free form): rows `winner_alias`, columns `loser_alias` (🎭 the made-up names -
  `winner_ref` / `loser_ref` for the codes), values Event count, filter Event name = `match_result` (add
  `game_type` as a filter or row). **Show player codes** on the owner's device says who each one really is.
- **Players' wins and losses**: rows `player_alias` (or `player_ref`), values Event count, two tabs filtered on `player_win`
  and `player_loss` - or one table with Event name as the columns.
- **Races**: `race_won` by `race_score` and `race_target`; `race_started` by `via`.
- **Sign-up funnel** (Explore › Funnel): `page_view` (page = home) → `sign_up` → `email_confirmed` →
  `login` → `game_started` → `match_result`.
- **What the lighter version needs**: Event name by Event count over 28 days (and `click_*` /
  `setting_change` by `control`). What's rarely used is what a lighter version can leave out.
- **🙋 Real use** (Explore › Free form): rows `use_kind`, columns `new_user`, values Total users and Event
  count, filter Event name = `app_used` - what the app is used for, by new and returning people. Rows
  `user_ref` instead: each person (browser) and what they used it for, `use_days` beside; `first_use_month`
  as rows for each month's newcomers.
- **Errors**: `app_error` by `kind`.
- **Library › Reports**: a "Pool games" detail report with dimension Event name, filtered to
  `match_result`, `race_won`, `game_started`, `session_started`, plus `game_type` and `mode` as
  secondary dimensions.

## Testing

- `tests/unit/analytics-catalogue.test.js` (in `npm test`) - this file against the code: every event the
  code sends is here and every event here is sent; each event's parameters exactly as the code gives
  them; every parameter in `js/analytics.js`'s `OWN` list; the tables and the JSON block agree; names in
  GA4's form; within GA4's limits.
- `tests/probe_analytics.js` - the tracking layer: on/off/IDs, clicks, settings, page views (one per page
  opened, `#leaderboard` included), the `set` before gtm.js, parameters cleared between pushes.
- `tests/probe_analytics_events.js` - the events in a real page: sign_up / login / email_confirmed sent
  once after the account pages' note, a 1-on-1 rack's `match_result` / `player_win` / `player_loss`
  codes, `race_won`, `game_undone`, a sample of the rest, Show player codes, every parameter sent as this
  file lists it, and no name, email or typed text in anything sent.

## The catalogue as data

For generating the Tag Manager import and the GA4 custom definitions. `events[].params` are each event's
own parameters (`commonParams` go with every event); `click_<id>` is a family of names (`pattern`).
`dimensions` and `metrics` use the GA4 Admin API's field names.

```json
{
  "container": "GTM-TCHN9LWS",
  "measurementId": "G-NJD8BS0WKW",
  "commonParams": ["page", "screen", "page_location", "page_title", "page_referrer"],
  "userProperties": ["app_version", "ui_language", "user_ref", "user_type", "use_days", "first_use_month"],
  "events": [
    { "event": "game_recorded", "params": ["game_type", "unit", "target", "mode", "team", "rotating_teams", "via"] },
    { "event": "match_result", "params": ["games_played", "winner_ref", "winner_alias", "loser_ref", "loser_alias", "players_count", "duration_s", "skunk", "won_race", "game_type", "unit", "target", "mode", "team", "rotating_teams", "via"] },
    { "event": "player_win", "params": ["player_ref", "player_alias", "opponent_refs", "opponent_aliases", "opponents_count", "won_race", "game_type", "unit", "target", "mode", "team", "rotating_teams", "via"] },
    { "event": "player_loss", "params": ["player_ref", "player_alias", "winner_refs", "winner_aliases", "won_race", "game_type", "unit", "target", "mode", "team", "rotating_teams", "via"] },
    { "event": "race_won", "params": ["winner_ref", "winner_alias", "loser_ref", "loser_alias", "race_target", "race_score", "game_type", "team", "via"] },
    { "event": "game_started", "params": ["kind", "players_count", "race_target", "game_type", "unit", "target", "mode"] },
    { "event": "session_started", "params": ["via", "players_count", "game_type", "unit", "target", "mode"] },
    { "event": "race_started", "params": ["via", "choice", "race_target", "game_type", "players_count"] },
    { "event": "game_undone", "params": ["kind", "via"] },
    { "event": "winner_changed", "params": ["team"] },
    { "event": "score_fixed", "params": ["kind", "team"] },
    { "event": "rack_won_by_tap", "params": ["game_type", "unit", "target", "mode"] },
    { "event": "balls_left_recorded", "params": ["count", "game_type", "via", "skunk"] },
    { "event": "shot_clock_used", "params": ["game_type", "unit", "target", "mode"] },
    { "event": "timed_session_started", "params": ["duration_s"] },
    { "event": "timed_session_ended", "params": ["duration_s", "count", "team"] },
    { "event": "practice_started", "params": ["game_type", "unit", "target", "mode"] },
    { "event": "winner_stays_on", "params": ["players_count", "game_type", "unit", "target", "mode"] },
    { "event": "winner_stays_off", "params": ["players_count", "game_type", "unit", "target", "mode"] },
    { "event": "player_added", "params": ["player_ref", "player_alias", "players_now"] },
    { "event": "player_removed", "params": ["player_ref", "player_alias", "players_now"] },
    { "event": "player_renamed", "params": ["player_ref", "player_alias"] },
    { "event": "roster_loaded", "params": ["kind", "players_count", "count"] },
    { "event": "teams_set", "params": ["count", "rotating_teams"] },
    { "event": "rotation_set", "params": ["choice", "count"] },
    { "event": "player_seat_swapped", "params": ["mode", "choice"] },
    { "event": "player_renamed_on_board", "params": ["choice"] },
    { "event": "night_ended", "params": ["count", "players_count"] },
    { "event": "day_report_shared", "params": ["method", "via", "kind"] },
    { "event": "report_archived", "params": ["players_count"] },
    { "event": "player_report_shared", "params": ["method"] },
    { "event": "night_3d_shared", "params": ["kind", "choice"] },
    { "event": "tournament_created", "params": ["kind", "players_count", "game_type", "race_target", "count"] },
    { "event": "tournament_started", "params": ["kind", "players_count"] },
    { "event": "tournament_match_recorded", "params": ["kind", "winner_ref", "winner_alias", "loser_ref", "loser_alias", "via", "race_score", "game_type"] },
    { "event": "tournament_finished", "params": ["kind", "players_count", "game_type", "winner_ref", "winner_alias"] },
    { "event": "payouts_calculated", "params": ["players_count", "count", "kind"] },
    { "event": "league_created", "params": ["kind", "choice"] },
    { "event": "league_match_recorded", "params": ["kind", "via", "games_played", "winner_ref", "winner_alias", "loser_ref", "loser_alias", "race_score"] },
    { "event": "challonge_pushed", "params": ["kind", "count"] },
    { "event": "leaderboard_opened", "params": ["method"] },
    { "event": "leaderboard_method_set", "params": ["method"] },
    { "event": "player_page_opened", "params": ["player_ref", "player_alias"] },
    { "event": "history_replayed", "params": [] },
    { "event": "camera_connected", "params": ["kind", "count"] },
    { "event": "camera_disconnected", "params": ["kind"] },
    { "event": "recognition_on", "params": [] },
    { "event": "recognition_off", "params": [] },
    { "event": "recording_started", "params": ["via", "kind"] },
    { "event": "recording_paused", "params": ["duration_s"] },
    { "event": "recording_stopped", "params": ["via", "duration_s"] },
    { "event": "cue_marked", "params": ["kind", "via"] },
    { "event": "auto_cue_on", "params": ["via"] },
    { "event": "highlights_made", "params": ["count", "method", "kind"] },
    { "event": "one_video_made", "params": ["count", "duration_s", "kind", "via"] },
    { "event": "shot_scan_run", "params": ["kind", "count", "duration_s"] },
    { "event": "voice_command", "params": ["kind", "via", "choice"] },
    { "event": "audio_score_on", "params": [] },
    { "event": "audio_score_off", "params": [] },
    { "event": "backup_made", "params": ["method"] },
    { "event": "restore_done", "params": ["method", "kind"] },
    { "event": "reset_done", "params": ["kind"] },
    { "event": "features_preset", "params": ["kind"] },
    { "event": "club_created", "params": ["via"] },
    { "event": "club_joined", "params": [] },
    { "event": "club_invite_requested", "params": [] },
    { "event": "club_switched", "params": ["choice"] },
    { "event": "club_left", "params": [] },
    { "event": "online_mode_on", "params": ["via", "choice"] },
    { "event": "online_mode_off", "params": [] },
    { "event": "sync_conflict", "params": [] },
    { "event": "club_game_sent", "params": ["choice"] },
    { "event": "club_game_voided", "params": ["choice"] },
    { "event": "night_closed", "params": ["via"] },
    { "event": "club_game_updated", "params": [] },
    { "event": "club_table_opened", "params": ["choice"] },
    { "event": "club_table_watch", "params": ["choice"] },
    { "event": "club_table_taken_over", "params": [] },
    { "event": "club_table_refused", "params": [] },
    { "event": "host_game_started", "params": [] },
    { "event": "host_game_stopped", "params": [] },
    { "event": "host_game_shared", "params": ["choice"] },
    { "event": "host_request_answered", "params": ["choice", "kind"] },
    { "event": "host_link_opened", "params": [] },
    { "event": "host_link_result", "params": ["choice"] },
    { "event": "club_player_added", "params": ["choice", "via"] },
    { "event": "club_import_uploaded", "params": ["count"] },
    { "event": "sign_up", "params": ["method"] },
    { "event": "email_confirmed", "params": [] },
    { "event": "login", "params": ["method"] },
    { "event": "app_error", "params": ["kind"] },
    { "event": "page_view", "params": [] },
    { "event": "click_<id>", "pattern": "^click_[a-z0-9_]{1,34}$", "params": ["control", "area", "opening"] },
    { "event": "ui_click", "params": ["control", "area", "opening"] },
    { "event": "setting_change", "params": ["control", "area", "choice"] },
    { "event": "keyboard_shortcut", "params": ["kind"] },
    { "event": "context_menu_opened", "params": ["kind", "via"] },
    { "event": "app_used", "params": ["use_kind", "new_user", "use_day", "game_type", "race_target", "via"] }
  ],
  "dimensions": [
    { "parameterName": "page", "displayName": "Page", "scope": "EVENT" },
    { "parameterName": "screen", "displayName": "Screen", "scope": "EVENT" },
    { "parameterName": "control", "displayName": "Control", "scope": "EVENT" },
    { "parameterName": "area", "displayName": "Area", "scope": "EVENT" },
    { "parameterName": "opening", "displayName": "Opening", "scope": "EVENT" },
    { "parameterName": "choice", "displayName": "Choice", "scope": "EVENT" },
    { "parameterName": "game_type", "displayName": "Game type", "scope": "EVENT" },
    { "parameterName": "unit", "displayName": "Game unit", "scope": "EVENT" },
    { "parameterName": "target", "displayName": "Game target", "scope": "EVENT" },
    { "parameterName": "team", "displayName": "Team game", "scope": "EVENT" },
    { "parameterName": "rotating_teams", "displayName": "Rotating teams", "scope": "EVENT" },
    { "parameterName": "via", "displayName": "Via", "scope": "EVENT" },
    { "parameterName": "mode", "displayName": "Mode", "scope": "EVENT" },
    { "parameterName": "player_ref", "displayName": "Player", "scope": "EVENT" },
    { "parameterName": "won_race", "displayName": "Won a race", "scope": "EVENT" },
    { "parameterName": "opponent_refs", "displayName": "Opponents", "scope": "EVENT" },
    { "parameterName": "winner_refs", "displayName": "Winners", "scope": "EVENT" },
    { "parameterName": "winner_ref", "displayName": "Winner", "scope": "EVENT" },
    { "parameterName": "loser_ref", "displayName": "Loser", "scope": "EVENT" },
    { "parameterName": "player_alias", "displayName": "Player fake name", "scope": "EVENT" },
    { "parameterName": "winner_alias", "displayName": "Winner fake name", "scope": "EVENT" },
    { "parameterName": "loser_alias", "displayName": "Loser fake name", "scope": "EVENT" },
    { "parameterName": "opponent_aliases", "displayName": "Opponents fake names", "scope": "EVENT" },
    { "parameterName": "winner_aliases", "displayName": "Winners fake names", "scope": "EVENT" },
    { "parameterName": "skunk", "displayName": "Skunk", "scope": "EVENT" },
    { "parameterName": "race_target", "displayName": "Race to", "scope": "EVENT" },
    { "parameterName": "race_score", "displayName": "Race score", "scope": "EVENT" },
    { "parameterName": "method", "displayName": "Method", "scope": "EVENT" },
    { "parameterName": "kind", "displayName": "Kind", "scope": "EVENT" },
    { "parameterName": "use_kind", "displayName": "Use", "scope": "EVENT" },
    { "parameterName": "new_user", "displayName": "New user", "scope": "EVENT" },
    { "parameterName": "use_day", "displayName": "Day of use", "scope": "EVENT" },
    { "parameterName": "app_version", "displayName": "App version", "scope": "USER" },
    { "parameterName": "ui_language", "displayName": "Language", "scope": "USER" },
    { "parameterName": "user_ref", "displayName": "User", "scope": "USER" },
    { "parameterName": "user_type", "displayName": "User type", "scope": "USER" },
    { "parameterName": "use_days", "displayName": "Days of use", "scope": "USER" },
    { "parameterName": "first_use_month", "displayName": "First use", "scope": "USER" }
  ],
  "metrics": [
    { "parameterName": "games_played", "displayName": "Games played", "measurementUnit": "STANDARD", "scope": "EVENT" },
    { "parameterName": "players_count", "displayName": "Players", "measurementUnit": "STANDARD", "scope": "EVENT" },
    { "parameterName": "players_now", "displayName": "Players on roster", "measurementUnit": "STANDARD", "scope": "EVENT" },
    { "parameterName": "opponents_count", "displayName": "Opponents beaten", "measurementUnit": "STANDARD", "scope": "EVENT" },
    { "parameterName": "duration_s", "displayName": "Duration", "measurementUnit": "SECONDS", "scope": "EVENT" },
    { "parameterName": "count", "displayName": "Count", "measurementUnit": "STANDARD", "scope": "EVENT" }
  ],
  "keyEvents": ["app_used", "sign_up", "email_confirmed", "game_started", "match_result", "race_won", "tournament_finished", "club_created", "club_joined"]
}
```
