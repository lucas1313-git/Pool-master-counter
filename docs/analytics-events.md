# 📊 Analytics events - the catalogue

Every event Pool Master Counter sends to Google Analytics 4, what each parameter means and which
values it can take. **This is the single source of truth for setting up Tag Manager and GA4.** The
owner, 2026-12-07: *"i need you to generate events for everything the app does, also custom events for
wins, registrations, losses, the events need to have a parameter that would le Analytic to know who
win against who, I will need you to setup Analytic with goals and custom events reporting"*.

How events travel: [`js/analytics.js`](../js/analytics.js) pushes each one to the page's `dataLayer` as
`{ event: "<name>", <parameter>: <value>, … }`. The site's Tag Manager container **GTM-TCHN9LWS** picks
it up and its GA4 event tag sends it to the GA4 property **G-NJD8BS0WKW** under the same name. (A
device can turn tracking off, or send to another `G-`/`GTM-` ID, in 💾 Backup & Restore › 📊 Usage
tracking - see [usage-tracking.md](usage-tracking.md).) A browser driven by a test sends nothing.

Where the events come from:

- **js/app.js** - the scoreboard (`trackGame`, `trackAction`, and a watch on what the board is set to,
  `analyticsWatchSaved`);
- **js/voice.js** - voice commands;
- **js/local-recorder.js** - 🎬 Record this session (the in-app recorder);
- **record.html** - the recording page; **js/cue-viewer.js** - 🎞️ Cues (cues.html) and the recording page;
- **js/analytics.js** itself - page views, clicks, setting changes, sign-ups and sign-ins (left by the
  account pages), script errors.

## The rules every event follows

- **Never a player's name, an email, a phone number, free text or the app's own ids.** A player appears
  only as a **player code**: `p` and 8 letters or digits (e.g. `pk3x9q2ma`), random, made on the
  device the first time that player is tracked, kept in that device's storage only (not in backups,
  not synced). The same player keeps the same code on that device. Two devices give the same player two
  different codes.
- The owner can read the codes on their own device: **💾 Backup & Restore › 📊 Usage tracking › Show
  player codes** lists every player with their code. That list is shown there only and never sent.
- Every value is a **code** (lower case, digits, `_`, `-`, `,`), a **number** or a **fixed word**.
  Several players in one parameter are comma-joined codes (`pk3x9q2ma,pz81mfe0c`), whole codes only,
  100 characters at most (GA4 keeps 100) - that is 10 players.
- Event names are snake_case, a letter first, 40 characters at most.
- An event is sent when the action **has happened** (the game saved, the backup written, the club
  joined), not when its button is pressed. Button presses are the click events.
- Tracking never gets in the app's way: every call is guarded and nothing in it can throw.

## Parameters every event carries

Sent by `js/analytics.js` with every event (built-in GA4 parameters except `page` and `screen`):

| Parameter | Type | Values |
|---|---|---|
| `page` | text | the page: `index` / `play` (the scoreboard), `home` (the welcome page), `cues`, `record` |
| `screen` | text | `main` (the board), or the screen open: `leaderboard`, `player`, `history`, `tournament`, `league`, `all-players`, `settings-<panel>` (e.g. `settings-night-3d`), a sheet (`end-night`, `new-game`, `menu`…) |
| `page_location` | text | the page's address with the screen's name after `#` - never the browser's own `#` part (a player's page has their name there) |
| `page_title` | text | `page`, or the screen's name |
| `page_referrer` | text | always empty |

User properties on every hit: `app_version` (the build, e.g. `20261207e`), `ui_language` (`english`,
`french`, `spanish`, `tagalog`, `cantonese`, or empty).

### "The game's words"

Several events carry the game on the board, in these parameters:

| Parameter | Type | Values |
|---|---|---|
| `game_type` | text | `8ball`, `8ballrotation`, `8ballpunishment`, `8ballreversed`, `9ball`, `9ball38`, `10ball`, `15ballrotation`, `straight`, `onepocket`, `snooker`, `custom` |
| `unit` | text | `rack`, `points`, `balls` |
| `target` | number | racks / points / balls to win one game (`1` for a one-rack game) |
| `mode` | text | `individual`, `teams` |

## The events

### Games and play

| Event | When it fires | Parameters |
|---|---|---|
| `game_recorded` | a game is saved | the game's words, `team` (`yes`/`no`), `rotating_teams` (`yes`/`no`), `via` (`board` - scored at the table, `fix` - put in afterwards with ✏️ Fix a score, `tournament`) |
| `match_result` | a game is saved: **who beat whom** (one per game) | `winner_ref` (code(s) - several for a team or several winners), `loser_ref` (code(s)), `players_count` (number), `duration_s` (number, when known), `skunk` (`yes`/`no`), `won_race` (`yes`/`no`), the game's words, `team`, `rotating_teams`, `via` |
| `player_win` | a game is saved: one per winner | `player_ref` (the winner's code), `opponent_refs` (the beaten players' codes), `opponents_count` (number), `won_race`, the game's words, `team`, `rotating_teams`, `via` |
| `player_loss` | a game is saved: one per player beaten | `player_ref` (the loser's code), `winner_refs` (the winners' codes), `won_race`, the game's words, `team`, `rotating_teams`, `via` |
| `race_won` | a saved game wins a race (race to N) | `winner_ref`, `loser_ref`, `race_target` (number: the race's N), `race_score` (text, numbers only: the winners' wins first - `5-3`, or `5-3-2` with a third side), `game_type`, `team`, `via` |
| `game_started` | a new game is set going: ▶ New game, the setup wizard, Just a counter | `kind` (`quick`, `quick_no_names` - no names typed, `wizard`, `counter`), `players_count`, the game's words (not for `counter`), `race_target` (`wizard` only) |
| `session_started` | the scores start afresh - a new session of play | `via` (`new_game`, `race_won` - the next race after one was won, `race_stopped` - 🏁 a race ended early, `timed_end` - a timed session's time was up, `saved` / `skipped` - after the save-the-session question, `reset` - New session), `players_count`, the game's words |
| `race_started` | a fresh race begins: a session starts with a race on, or 🏁 a second race for a newcomer | `via` (as `session_started`, or `second_race`), `race_target`, `game_type`, `players_count` |
| `game_undone` | a saved game, or a won race, is taken back | `kind` (`game`, `race`), `via` (`board` - ↩ Undo or the player's −, `banner` - the win banner's Undo, `race_screen` - the race-won screen) |
| `winner_changed` | the win banner gives the rack to the right player instead | `team` (`yes`/`no`) - a `game_recorded` for the right player follows |
| `score_fixed` | ✏️ Fix a score: a win added or taken back | `kind` (`plus`, `minus`), `team` (`yes`/`no`) - a `plus` also sends the game's `match_result` (via `fix`) |
| `rack_won_by_tap` | a rack game won by tapping the player's number on the board | the game's words |
| `balls_left_recorded` | balls left on the table put in after a win (the last value, one event a game) | `count` (number of balls), `game_type`, `via` (`banner`, `race_screen`), `skunk` (`yes`/`no`) |
| `shot_clock_used` | the shot clock is switched on | the game's words |
| `timed_session_started` | a timed session is switched on | `duration_s` (its length) |
| `timed_session_ended` | a timed session's time is up and it has a winner | `duration_s` (its length), `count` (the winner's wins), `team` (`yes`/`no`) |
| `practice_started` | Practice (not saved) is switched on | the game's words |

### Players and rosters

| Event | When it fires | Parameters |
|---|---|---|
| `player_added` | a player joins the roster | `player_ref`, `players_now` (number on the roster) |
| `player_removed` | a player is taken off the roster | `player_ref`, `players_now` |
| `player_renamed` | a player's name is changed (their code stays theirs) | `player_ref` |
| `roster_loaded` | a saved player list is loaded | `kind` (`list`, `quick_counter`), `players_count` (on the list), `count` (players added, `list` only) |
| `teams_set` | teams are made, or their number changes (Teams on) | `count` (number of teams), `rotating_teams` (`yes`/`no`) |
| `rotation_set` | the game rotation is switched on or off | `choice` (`on`, `off`), `count` (games in the lineup) |
| `winner_stays_on` | Winner Stays is switched on (any way: the checkbox, ⚙️ Game settings, voice, a quick game keeping it) | `players_count` (seated), the game's words |
| `winner_stays_off` | Winner Stays is switched off | `players_count`, the game's words |
| `player_seat_swapped` | someone from the bench takes a seat (⇄) | `mode`, `choice` (`newcomer` - new to a race in progress, `regular`) |

### Sessions and nights

| Event | When it fires | Parameters |
|---|---|---|
| `night_ended` | 🌙 End night is opened (tonight's standings shown) | `count` (games tonight), `players_count` |
| `day_report_shared` | the day report goes out | `method` (`copy`, `email`, `sms`, `share`, `csv`, `pdf` - printed, `image` - the colourful report), `via` (`day_report`, `end_night`), `kind` (`text`, `attachments` - backup or picture attached; `day_report` only). Never who it was sent to |
| `report_archived` | tonight's report goes into the Report Archive for the first time | `players_count` |
| `player_report_shared` | 📤 a player's report PDF is made | `method` (`pdf`) |
| `night_3d_shared` | 🧊 the night in 3D: its picture or video saved or shared | `kind` (`picture`, `video`), `choice` (`map`, `braid`) |

### Competition

| Event | When it fires | Parameters |
|---|---|---|
| `tournament_created` | a tournament is set up (its bracket made) | `kind` (format: `single`, `double`, `roundrobin`, `swiss`, `chips`), `players_count` (entrants), `game_type`, `race_target`, `count` (tables) |
| `tournament_started` | its first match begins | `kind`, `players_count` |
| `tournament_match_recorded` | a tournament match's result goes in | `kind`, `winner_ref`, `loser_ref` (a team's players, each), `race_score` (winner's score first, `played` only), `via` (`played`, `walkover`), `game_type` |
| `tournament_finished` | the tournament has its champion | `kind`, `players_count`, `game_type`, `winner_ref` (the champion's code(s)) |
| `payouts_calculated` | 💰 Payouts: the money changed, once per visit to the sheet, with a prize pool | `players_count` (the field), `count` (places paid), `kind` (`before` - before the end, `final`) |
| `league_created` | a league is created | `kind` (handicap system: `apa`, `bca`, `vnba`, `tap`), `choice` (format: `apa8ball`, `apa9ball`) |
| `league_match_recorded` | a league match is recorded on this device | `kind` (handicap system), `via` (`live`, `typed`, `forfeit`, `noshow`), `winner_ref`, `loser_ref`, `race_score` |
| `challonge_pushed` | results pushed to Challonge | `kind` (`day`, `tournament`, `race`), `count` (scores pushed) |

### Stats and screens

Screens are `page_view`s by name (`screen`). These add what a page view can't say:

| Event | When it fires | Parameters |
|---|---|---|
| `leaderboard_opened` | the Leaderboard opens | `method` (how it ranks: `mvp`, `performance`, `last10`, `best_nights`) |
| `leaderboard_method_set` | the Leaderboard's ranking method is changed | `method` |
| `player_page_opened` | a player's 📊 page opens (`page_view` says only `player`) | `player_ref` |
| `history_replayed` | 📈 History's ▶ replay starts | - |

The 3D night view is a panel: its opening is the `page_view` with `screen` `settings-night-3d` (no
event of its own).

### Video and camera

| Event | When it fires | Parameters |
|---|---|---|
| `camera_connected` | the camera starts: on this device, or the first camera phone through the computer's relay | `kind` (`same_device`, `phone`), `count` (phones, `phone` only) |
| `camera_disconnected` | the camera stops / the last phone goes | `kind` |
| `recognition_on` | player recognition is switched on (by hand, the camera wizard, or a new recording) | - |
| `recognition_off` | player recognition is switched off | - |
| `recording_started` | a recording starts | `via` (`computer` - record.html with the Mac's server, `website` - record.html on the website, `app` - 🎬 Record this session), `kind` (`mp4`/`webm` on record.html; `full`/`highlights` in the app) |
| `recording_paused` | ⏸ the recording is paused (record.html) | `duration_s` (recorded so far) |
| `recording_stopped` | the recording stops | `duration_s` (its length), `via` |
| `cue_marked` | a ⭐ cue is marked, or 🎯 Auto cue keeps a shot | `kind` (`manual`, `auto`), `via` (`button`, `key`, `scoreboard`, `voice`, `siri`) |
| `auto_cue_on` | 🎯 Auto cue starts looking for a shot | `via` |
| `highlights_made` | 🎬 Highlights: the reel is made | `count` (clips), `method` (`server`, `device`), `kind` (`night`, `player`) |
| `one_video_made` | 🎞 One video is made (🎞️ Cues) | `count` (clips), `duration_s` (its length), `kind` (`clips`, `with_3d`), `via` (`computer`, `website`) |
| `shot_scan_run` | 🔍 the recording was looked at for the balls that won the games | `kind` (`winning_shots`, `one_video`), `count` (wins looked at), `duration_s` (how long it took) |

### Voice

| Event | When it fires | Parameters |
|---|---|---|
| `voice_command` | a sentence is heard (hold-to-talk) or comes from Siri | `kind` (what it was: `win`, `undo`, `score`, `points`, `versus`, `game`, `race`, `target`, `race_or_target`, `session`, `add_players`, `set_playing`, `balls_left`, `shot_extension`, `shot_clock_reset`, `confirm_win`, `answer`, `qscore`, `rotation_set`, `rotation_add`, `rotation_remove`, `rotation_clear`, `rotation_mode`, `rotation_every`, `rec_mark`, `rec_finish`, `rec_auto`, `help`; `not_understood`, `error` - a name not known…), `via` (`microphone`, `siri`), `choice` (`done`, `refused`). **Never what was said** |
| `audio_score_on` | 🔊 Audio Score (the voice reading the score) is switched on | - |
| `audio_score_off` | …switched off | - |

### Data

| Event | When it fires | Parameters |
|---|---|---|
| `backup_made` | a backup is written | `method` (`file` - a download, `drive` - Google Drive, `share` - the share sheet) |
| `restore_done` | a backup is taken in | `method` (`merge` - added to what's here, `fresh` - a device with nothing yet, `replace`), `kind` (`replace` only: `everything`, `players_only`) |
| `reset_done` | a reset, once confirmed | `kind` (`today_stats`, `all_ratings`, `all_player_stats`, `roster_lists`, `tournament`, `player_stats` - one player's, `everything` - the full reset) |
| `features_preset` | 🧩 Features: a preset picked, or the boxes now make another one | `kind` (`basic`, `tournament`, `league`, `full`, `custom`) |

Language and theme changes are `setting_change` (`control` `language-select` / `theme-select`, `choice`
the code); a single feature box is `setting_change` with `control` `feature-<id>`.

### Online Clubs (☁️ Where your data lives)

| Event | When it fires | Parameters |
|---|---|---|
| `club_created` | a Club is created (this device then works from it - `online_mode_on` follows) | - |
| `club_joined` | 🔑 joined with an invite code | - |
| `club_invite_requested` | ✉️ an invitation requested from a manager | - |
| `club_switched` | this device moves from one Club to another | `choice` (`backup_first`, `no_backup`) |
| `club_left` | 🚪 a Club left | - |
| `online_mode_on` | this device starts working from a Club (from its own data) | `via` (`created`, `used`), `choice` (`backup_first`, `no_backup`; `used` only) |
| `online_mode_off` | 📱 back to this device | - |
| `sync_conflict` | two devices changed the same thing (a copy was kept) | - |

Never a Club's name or code, a manager's address or a typed name.

### Accounts

The account pages (sign up, sign in, confirm, password pages, 👤 Your account, /manage, /admin) **load
no analytics** - passwords are typed there. When a sign-up, a confirmation or a sign-in works there,
[`js/account-client.js`](../js/account-client.js) leaves a note in the browser's storage
(`poolMasterCounter.analyticsPending.v1`: only which one and when). The next page that has analytics -
the scoreboard (/play) or the welcome page - sends the event once, right after its page view, and
removes the note: a reload, or another tab, sends nothing again. A note older than a week is dropped.
The note is in the browser's storage, not the tab's, because the confirmation link opens in a new tab
from the email.

| Event | When it fires | Parameters |
|---|---|---|
| `sign_up` | an account was created (GA4 recommended event) | `method` (`email`) |
| `email_confirmed` | an email address was confirmed | - |
| `login` | a sign-in worked (GA4 recommended event) | `method` (`email`) |

No email, user id or account id in any of them.

### Errors

| Event | When it fires | Parameters |
|---|---|---|
| `app_error` | something went wrong that's worth knowing | `kind` (`storage_full` - the browser's storage is full, `save_failed` - another refusal to save, `sync_failed` - the Club's syncing stopped on an error, `cloud_full` - the Club's space is full, `script_error` - an error in the site's own code nobody caught). Once per page per kind (`sync_failed`: each time it starts failing). Never the error's words |

### Page views, clicks and settings (from before)

| Event | When it fires | Parameters |
|---|---|---|
| `page_view` | **once per page opened**, then each screen opened | (the common ones) |
| `click_<id>` / `click_menu_<key>` | a button, link, tab or menu item with an id or menu key is used (e.g. `click_board_menu`, `click_menu_new_game`, `click_usage_codes`) | `control` (its id / `menu:` key), `area` (the panel or page round it), `opening` (a toggle: `yes`/`no`) |
| `ui_click` | the same for controls the code makes without an id (chips, rows) | `control` (`<class>@<area>` or `words:<key>`), `area` |
| `setting_change` | a checkbox, a choice or a slider changes | `control`, `area`, `choice` (only a code: `on`/`off`, a theme, a language, a game, a number) |

### Why there were two page views, and what fixed it

On the live site two `page_view` hits reached GA4 for each page, with gtag.js directly and through Tag
Manager. One was the app's; the other was **Google's own**, sent by the Google tag as it loaded. Seen with
the real tags (collect requests captured and blocked, 2026-12-07): even a bare page with
`gtag('config', 'G-NJD8BS0WKW', { send_page_view: false })` sends a page view, and the page's own config
words (its `page_title`, `allow_ad_personalization_signals: false` - `npa=0` in the hits) are ignored.
The property's Google tag configures itself as it loads, with its setting **"Ignore duplicate instances
of on-page configuration"** on, so the page's `config` - and the container's Google tag's
`send_page_view: false` - is dropped as a duplicate. A `gtag('set', …)` before Google's script is taken.

The fix, in `js/analytics.js`: `gtag("set", { send_page_view: false, allow_google_signals: false,
allow_ad_personalization_signals: false })` is pushed before gtm.js / gtag.js load. Measured with the
real container afterwards: one `page_view` per page, `npa=1`. Second cause, in the app itself: an
address that opens a screen as the page starts (`/play#leaderboard`) sent `page_view` "main" and then
"leaderboard". The page's own page view now waits for the scoreboard's start to open the screen
(`PMCAnalytics.holdLoadView`, 5 s at most): one `page_view` with `screen` `leaderboard`.
`tests/probe_analytics.js` checks both.

## Tag Manager (GTM-TCHN9LWS): what to change

The container as published on 2026-12-07 has one GA4 event tag (`{{Event}}` as its name, 19 event
parameters, 2 user properties) on a trigger that lists eight events by name, and a Google tag on
Initialization. To take the new events:

1. **The trigger** of the GA4 event tag: Custom Event, **Event name matches RegEx
   `^[a-z][a-z0-9_]{0,39}$`**. It matches every event above. It never matches Tag Manager's own
   (`gtm.js`, `gtm.dom`, `gtm.load`, `gtm.scrollDepth` - they have a dot). The list of names would
   otherwise need updating with every new event.
2. **A Data Layer Variable** (version 2, default value undefined) for each new parameter:
   `opponent_refs`, `opponents_count`, `winner_refs`, `winner_ref`, `loser_ref`, `players_count`,
   `duration_s`, `skunk`, `race_target`, `race_score`, `method`, `kind`, `count`.
3. **The GA4 event tag's Event Parameters**: add each of those 13, name = the parameter, value = its
   variable. That makes 32 parameters (25 is the most one event carries; a tag can list more).
4. **The Google tag**: keep `send_page_view` false, `allow_google_signals` false,
   `allow_ad_personalization_signals` false. The page now sets them too.
5. Preview with the scoreboard open (and an ID on), play a rack: `match_result`, `player_win`,
   `player_loss` should fire the GA4 event tag with `winner_ref` / `loser_ref`. Then Submit.

`js/analytics.js` clears every event's own parameters between pushes (its `OWN` list), so one event never
carries another's values.

## GA4 (G-NJD8BS0WKW): what to set up

### Data stream settings

- **Enhanced measurement: off** (it is on: scroll, outbound clicks, site search, form interactions, video,
  file downloads and history page views are all switched on in the served tag). The app sends its own page
  views. Google's would add a second set with the browser's own address, which can hold a player's name
  after `#`.
- **Configure tag settings › Show more › Manage automatic event detection / User-provided data
  collection: automatic detection off.** The served tag has automatic detection of emails, phone numbers
  and addresses on. The scoreboard has contact fields (emails, phones), and the owner's rule is no email in
  analytics.
- **"Ignore duplicate instances of on-page configuration"** may stay on (the page's `set` covers it), or
  be turned off.

### Custom dimensions (event-scoped) - 24

| Parameter | Display name | What it is |
|---|---|---|
| `page` | Page | which page: index/play, home, cues, record |
| `screen` | Screen | the screen open |
| `control` | Control | the button or setting used |
| `area` | Area | the panel or page round it |
| `opening` | Opening | a toggle opened (`yes`) or closed |
| `choice` | Choice | a setting's value, or an event's choice |
| `game_type` | Game type | the game |
| `unit` | Game unit | rack / points / balls |
| `target` | Game target | a game's target (a number, as a dimension: 1, 5, 100) |
| `team` | Team game | yes / no |
| `rotating_teams` | Rotating teams | yes / no |
| `via` | Via | how or where it happened |
| `mode` | Mode | individual / teams |
| `player_ref` | Player | a player's code |
| `won_race` | Won a race | yes / no |
| `opponent_refs` | Opponents | the codes a winner beat |
| `winner_refs` | Winners | the codes a loser lost to |
| `winner_ref` | Winner | the winner's code(s) |
| `loser_ref` | Loser | the loser's code(s) |
| `skunk` | Skunk | yes / no |
| `race_target` | Race to | a race's N (a number, as a dimension) |
| `race_score` | Race score | "5-3" |
| `method` | Method | how: email, file, drive, merge, a ranking method… |
| `kind` | Kind | what kind: a format, a reset, a voice command… |

User-scoped custom dimensions: `app_version` (App version), `ui_language` (Language).

### Custom metrics (event-scoped) - 5

| Parameter | Display name | Unit | What it counts |
|---|---|---|---|
| `players_count` | Players | Standard | players in the game, list, field or night |
| `players_now` | Players on roster | Standard | the roster's size after a change |
| `opponents_count` | Opponents beaten | Standard | players a winner beat in one game |
| `duration_s` | Duration | Time › Seconds | a game's, recording's, video's or timed session's length |
| `count` | Count | Standard | the event's own number: balls left, teams, places paid, clips, games tonight, scores pushed… |

29 of the 50 + 50 a standard property allows. `player_ref`, `winner_ref` and `loser_ref` have many
values. Standard reports group the rare ones as "(other)", so read them in **Explore**.

### Key events (goals) - recommended

| Key event | Why |
|---|---|
| `sign_up` | an account made |
| `email_confirmed` | the account confirmed - the sign-up finished |
| `game_started` | someone started playing (the main activation) |
| `match_result` | a game was played to the end and saved - the core use |
| `race_won` | a whole race played out |
| `tournament_finished` | a tournament run to its champion |
| `club_created` | an online Club made (the full version's online data) |
| `club_joined` | a player joined a Club |

`login` and `recording_started` can be added if sign-ins or recording matter as goals. GA4 allows 30.

### Reports and explorations

- **Who beat whom** (Explore › Free form): rows `winner_ref`, columns `loser_ref`, values Event count,
  filter Event name = `match_result` (add `game_type` as a filter or row). Read the codes with **Show
  player codes** on the owner's device.
- **Players' wins and losses**: rows `player_ref`, values Event count, two tabs filtered on `player_win`
  and `player_loss` - or one table with Event name as the columns.
- **Races**: `race_won` by `race_score` and `race_target`; `race_started` by `via`.
- **Sign-up funnel** (Explore › Funnel): `page_view` (page = home) → `sign_up` → `email_confirmed` →
  `login` → `game_started` → `match_result`.
- **What the lighter version needs**: Event name by Event count over 28 days (and `click_*` /
  `setting_change` by `control`). What's rarely used is what a lighter version can leave out.
- **Errors**: `app_error` by `kind`.
- **Library › Reports**: a "Pool games" detail report with dimension Event name, filtered to
  `match_result`, `race_won`, `game_started`, `session_started`, plus `game_type` and `mode` as
  secondary dimensions.

## Testing

- `tests/probe_analytics.js` - the tracking layer: on/off/IDs, clicks, settings, page views (one per page
  opened, `#leaderboard` included), the `set` before gtm.js, parameters cleared between pushes.
- `tests/probe_analytics_events.js` - the events here: sign_up / login / email_confirmed sent once after
  the account pages' note, a 1-on-1 rack's `match_result` / `player_win` / `player_loss` codes, `race_won`,
  `game_undone`, a sample of the rest, Show player codes, and that no name, email or typed text is in
  anything sent.
