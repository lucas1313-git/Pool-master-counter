# Pool Master Counter

**🇬🇧 English** · [🇫🇷 Français](README.fr.md) · [🇪🇸 Español](README.es.md) · [🇭🇰 廣東話](README.zh-yue.md)

A touch-friendly pool scoring app for phone, tablet, or desktop. It runs in the browser — no account needed to play, no build step — and remembers everything on the device it's used on, or, signed in with a free account, in an online Club shared between devices and people: your roster, career stats, player ratings, saved player lists, game-order rotations, tournament brackets, and daily notes.

![Live scoreboard](docs/screenshots/live-scoreboard.jpg)

## Table of contents

- [Quick start: the Setup Wizard](#quick-start-the-setup-wizard)
- [Manual setup](#manual-setup)
- [Themes](#themes)
- [Players & saved player lists](#players--saved-player-lists)
- [Live play & scoreboard](#live-play--scoreboard)
- [Game Order (rotations)](#game-order-rotations)
- [Tournaments (single, double & round robin)](#tournaments-single-double--round-robin)
- [All Players & career stats](#all-players--career-stats)
- [Individual player page](#individual-player-page)
- [Player ratings](#player-ratings)
- [Sound](#sound)
- [Today's Notes & Day Report](#todays-notes--day-report)
- [💰 Gambling: balls left, wins and debts](#-gambling-balls-left-wins-and-debts)
- [Help & Guide](#help--guide)
- [Focus Mode](#focus-mode)
- [🧩 Select App Features: Basic or Full](#-select-app-features-basic-or-full)
- [Backup, import/export & data safety](#backup-importexport--data-safety)
- [Names are case-insensitive](#names-are-case-insensitive)
- [Data & privacy](#data--privacy)
- [Running it](#running-it)
- [Testing](#testing)
- [Project structure](#project-structure)

## Quick start: the Setup Wizard

The fastest way to get a game going is the **🧙 Start Wizard** button at the top of the page. It walks through everything needed to start playing in five short steps, explaining each one in plain language along the way.

![Setup Wizard, step 1: choosing a game type and format](docs/screenshots/wizard-step1.jpg)

1. **Game type & format** — pick the game (8-Ball, 9-Ball, Straight Pool, One Pocket, etc.) and how you want to play:
   - **Individual** — casual play, no fixed target.
   - **Race To** — first to a target number of wins; the wizard asks for the number. This is a Tournament too — see [Tournaments](#tournaments-single-double--round-robin).
   - **Tournament Elimination** — skips straight to the bracket setup described below instead of a regular session.
2. **Players** — load an existing saved player list, add new players, or both.
3. **Playing vs. Standby** — turn "Playing" on for everyone in this game; anyone left on "Standby" sits out but stays on the roster for later. At least two players must be marked Playing to continue.
4. **Rotation** — a plain-language yes/no: "Do you want to automatically switch between game types?" Choosing yes reveals the same rotation builder described in [Game Order](#game-order-rotations); choosing no skips straight to the summary.
5. **Review & Start** — a summary of every choice made. Hitting **Start Game** applies everything, switches to [Focus Mode](#focus-mode), and closes the wizard. Choosing Tournament Elimination in step 1 changes this into **Go to Tournament Setup**, which hands off to the tournament page instead.

Canceling the wizard at any point is safe — any players you added or rotation changes you made are already saved (the same way they would be if you'd used the panels directly), so nothing is lost or rolled back.

## Manual setup

Prefer to configure things yourself instead of the wizard? The main page has the same controls laid out as panels, top to bottom: **Backup & Transfer** (collapsed by default — tap the chevron to expand), **Game Order**, **Current Game**, and **Players**.

![Game Order and Current Game panels](docs/screenshots/setup-panels.jpg)

- **Current Game** — pick the game type, the target number, and its unit (rack/balls/points — adjustable independently of the game type's usual default, so e.g. One Pocket can target "1 rack" instead of its usual "8 balls"), Individual vs. Teams mode, and the race-to-wins milestone for the whole session.
- **Game Order** — see [below](#game-order-rotations).
- **Players** — see [below](#players--saved-player-lists).

## Themes

![The theme selector, pinned to the top-right corner](docs/screenshots/themes.jpg)

A **🎨 Theme** dropdown, pinned to the actual top-right corner of the viewport on every page, switches the whole app's colors and font in one tap and remembers the choice across reloads (applied synchronously before the page paints, so there's no flash of the wrong theme). Ten palettes, grouped in the dropdown:

- **Dark** — Crimson Felt (the original look, and the default), Emerald Rail, Neon Arcade (monospace font), Midnight Ivory (serif font), Sunset Chalk, Obsidian Break.
- **Bright** — Daybreak Chalk and Pearl Lounge, genuine light-mode palettes rather than just a lighter dark theme.
- **High Contrast** — Blackout Contrast (black/yellow/white) and Paper Contrast (white/black/blue), for maximum legibility.

Every color that needs to read clearly against an accent-colored background (buttons, toggles, badges) is computed per theme to stay WCAG-legible rather than assumed — so a button never ends up with barely-readable text just because a theme's accent happens to be dark. The graphs' own background (see [All Players](#all-players--career-stats)) gets the same per-theme treatment: a faint tinted wash of that theme's own accent color, never a flat neutral gray.

## Players & saved player lists

![Players panel: roster, saved lists, and export/import](docs/screenshots/players-panel.jpg)

- **Add a player** by typing a name and tapping **Add**. Names are automatically capitalized ("bob smith" → "Bob Smith") and checked for duplicates as you type — the Add button stays disabled and a red note explains the conflict if the nickname is already on the roster; add a last name or initial to tell two players apart.
- **Standby / Playing** — tap a player's badge to move them in or out of the current game without removing them from the roster.
- **Remove a player** (✕) takes them off today's active list only — their career stats and game history stay on the device and still show up on the [All Players page](#all-players--career-stats).
- **Saved player lists** — pick a previously saved list from the dropdown and tap **Load Player List** to add anyone from that list who isn't already on the roster (existing players and any in-progress game are never touched or reset).
- **Auto-save** — any time the roster actually changes (a player added, removed, or a saved list loaded) or a new game is credited, the app checks whether that exact set of players is already saved. If it isn't, it's saved as a new entry in the dropdown *and* a fresh backup JSON file is downloaded automatically — so every distinct group you've ever played with is one click away, with no manual saving required.
- **Export / Import Player Lists** — a dedicated, hand-editable JSON format (separate from the full data backup) for writing or tweaking player lists outside the app. Import accepts that format, a full backup's roster list, or even a bare array of names, and never creates duplicates on repeated imports.
- **Jump to a player's stats page** — wherever a player's name appears (the scoreboard, Standings, a tournament match card, All Players), a small icon button right next to it opens that player's own [stats page](#individual-player-page) in one tap.

## Live play & scoreboard

![Scoreboard mid-session](docs/screenshots/live-scoreboard.jpg)

- Tap **+** / **−** on a player's card to track balls, points, or racks toward the current game's target; each distinct positive/negative tap plays its own synthesized tone (no audio files — see [Sound](#sound)).
- Reaching the game's target banks a win for that player (or team) and starts the next game automatically.
- **Tourney win** — each card's own progress toward the session's race-to-wins milestone (a large, bold number so it reads at a glance from across the table). Completing it is a Tournament win — see [Tournaments](#tournaments-single-double--round-robin).
- **Standings** show live progress toward the race-to-wins milestone, both by team and individually.
- **Milestone, On-the-Hill, and Game Changed pop-ups** celebrate a race-to win, warn when someone is one win from it, and announce when the rotation switches game types. Winning the whole race-to-N milestone plays the same Ode to Joy fanfare a bracket Tournament champion gets — see [Sound](#sound).
- **Practice (not saved)** — in **🎱 Game** (or Current Session on the full page): a purely in-memory session; nothing is saved (no state, career stats, or ratings) until it's turned off. It asks before it goes on, and **PRACTICE · NOT SAVED** stays on the board the whole time. Wins still count live on screen for the rest of the browser tab, but none of it survives a reload — useful for a throwaway practice session that shouldn't count.
- **🔊 Sounds** (☰ Menu › Sounds) — **All** (the default: every point beeps too), **Wins only** (a rack or race won, plus any clock or cue tick you switched on) or **Off**, and a volume. **Celebrations** there turns the big race-won screen on or off.
- **↩ Undo** (above the score cards and in each win's banner) takes back the last score — a point or a rack won — with the board exactly as it was (scores, seats, ratings), up to 20 times; **🔄 Change winner** gives the last rack to the right player, and **Recent Games** has ✏️ Edit (who won, the score) and 🗑 Delete on every game today. **Reset Current Game**, **Share Standings** (pre-filled email), and **Export Session** (JSON) are one tap away.
- **New Game** starts a fresh session; if there are unsaved games it offers to save them to career stats first, skip saving, or cancel.
- **Recent Games** lists everything played this session.

## Game Order (rotations)

Turn on **Rotate game types automatically** to have the app cycle through a sequence of game *rules* on its own — for example, one rack of 8-Ball, then three racks of 8-Ball, then 9-Ball.

- Each step in the order is its own rule — game type, target number, and unit — not just a game type, so the same game type can appear more than once with different rules ("8-Ball — 1 rack" and "8-Ball — 3 racks" as two distinct steps). Build the order with the game-type dropdown plus a target and unit field, and **+ Add to Order**; reorder or remove entries with the ↑ / ↓ / ✕ controls, or edit a step's target/unit right in the list. The list always shows each step's full rule, not just its game type.
- **Switch every N games** controls how often it advances, and the status line always shows the current rule, the next one, and how many games remain until the switch.
- **Saved rotations** work exactly like saved player lists: pick one from the **Load Rotation** dropdown to replace the current order outright (a sequence isn't something to merge), and any genuinely new sequence you build is automatically saved as a new loadable entry the moment it's set up or a game is played with it.

## Tournaments (single, double & round robin)

![Round Robin: live standings plus every match at once](docs/screenshots/tournament-roundrobin.jpg)

Tap **🏆 Tournament** (or choose Tournament Elimination in the wizard) to run a knockout bracket — or a round robin — instead of a regular session.

**Format** — five choices, each explained inline before you pick:

- **Double Elimination** — lose once, drop to a losers bracket for a second chance; lose twice and you're out. The default: fairer, but longer.
- **Single Elimination** — lose once and you're out. Faster, no losers bracket or grand final.
- **Round Robin** — no elimination at all. Every player faces every other player exactly once (match order is a random shuffle — there's no seeding to speak of), and once every match has a result, whoever has the most match wins is champion; a tie at the top makes every tied player a champion together. Best for a casual group where everyone should get equal games in, especially with a small group.
- **🇨🇭 Swiss** — no elimination either: a fixed number of rounds, each pairing players with similar records; the most match wins at the end is champion.
- **🪙 Chip Tournament** — chips by rating, one waiting line, out when your chips run out; see [Chip tournaments](#-chip-tournaments).

Setup is otherwise the same regardless of format: pick the game type, per-match target, race-to for each match, and check off who's competing.

- **Bracket formats** render the Winners bracket (and, in double elimination, the Losers bracket and Grand Final) as a horizontal tree with connector lines, so the whole bracket's shape is visible at a glance. Eliminated players are struck through.
- **Round Robin** instead shows a live **Standings** list — ranked by match wins, updating after every match — above a **Matches** grid showing every pairing at once (not just what's currently playable), so there's always a full view of what's done and what's left.
- Each match plays out on the same familiar +/− scoreboard used everywhere else; the currently active match is highlighted and can't be re-triggered accidentally.
- The eventual champion (or co-champions, in a Round Robin tie) gets a 👑, and the finishing fanfare plays about a second later — see [Sound](#sound).
- Every rack played in a tournament still counts toward each player's career stats, rating, and the All Players graphs — it isn't a separate, disconnected pool of data.

### 🪙 Chip tournaments

The weekly favourite: everyone gets **chips by rating** and waits in **one line**; the next two in line go to the first free table; the **loser of each game gives up a chip** and is out at 0; the **last player with chips wins**.

- **The chip chart** (in the wizard, under the format): rating bands to chips — by default 4 chips up to a rating of 399, 3 up to 549, 2 above — so weaker players have more lives. Add, change or remove bands; the chart is kept for every chip tournament after (and goes in backups).
- **Tables**: with several, the next game goes to the next free table on its own (the multi-table queue, as in the other formats); nobody plays the player they just played while someone else is waiting. A player who comes off a table goes to the back of the line, the winner first.
- **The board** shows everyone with their chips (●●○), where they are (at table 2 · next game against Jo · 3rd in line · out, 9th) and the latest games; **📺 Next up** on the TV shows the live tables, the next game and everyone's chips.
- **Late players** get their chips from the chart and join the back of the line; **a withdrawn player** is out at once. A finished game's result can't be changed (its chip has already moved the line on) — undo a rack while the game is still on the table instead.
- Final placings: the champion, then the last one out, and so on.

### 💰 Payouts, side pots and a Calcutta

Bookkeeping only: nothing is paid or charged. **💰 Payouts** on the tournament screen (the host's device) keeps the money for the event:

- **Entry fee, green fee, added money and house cut.** The prize pool is the entry fees, less the house cut (a percent of the entries, rounded down), plus added money; green fees are the house's. It updates live, late players included: "Collect $25 from each of the 16 players · Prize pool: $388".
- **A payout table by field size**, best place first, in percent: 70/30 up to 8 players, 50/30/20 up to 16, 6 places up to 24, 8 up to 32, 16 up to 64. Edit this field's row in place, or ✏️ every row (add, remove, back to the defaults); the table is kept for every tournament after and goes in backups. A shared place (single elimination's 3rd–4th) splits the places it covers. Every share is a whole currency unit; what rounding leaves over goes to the winner, so the shares always add up to the pool.
- **Side pots** (a break-and-run pot...): a buy-in times the entries, to its winner.
- **A Calcutta**: a buyer and a bid for each player; the bids less the house cut are split by where each player finishes, with the same table, and paid to their buyer.
- When it's over the champion banner says what the winner takes (and who collects the Calcutta), the placings show each place's share, and the Day Report's tournament line lists every payout, side pot and Calcutta share (the CSV has a Payouts column). Changed after the end, they follow.

### Race-to-N sessions count as Tournaments too

A regular session's race-to-wins milestone (the **Tourney win** counter on the scoreboard) is a Tournament in every stat that tracks them, on top of bracket Tournaments — reaching it credits a Tournament win for the winner (or winning team) and a Tournament loss for everyone else who was playing, exactly like a bracket champion and the players they beat. This is derived automatically from existing game history, so it applies retroactively too — every race-to-N session ever completed on a device shows up the moment this feature is present, not just new ones going forward.

## All Players & career stats

![All Players, bar view](docs/screenshots/all-players-bars.jpg)

Tap **📊 All Players** to see everyone who has ever played on this device — including players no longer on the active roster and anyone who only appears in this session's not-yet-saved history.

- **Sort** by win percentage, total wins, or name, and filter the **time period** shown (Today, 1 Week, 1 Month, 6 Months, 1 Year, All Time).
- **Bar view** shows Games Played / Won / Lost as scaled bars, Tournaments Played / Won / Lost right below them (only shown for a player who's actually entered one), and a timeline of when each player played.
- **📈 See as Graph** switches to a cumulative line chart per player instead (see below).
- **👥 Current Roster Only** hides everyone not currently on the live roster, without deleting anything — turn it off to see everyone again.

![All Players, graph view, with legend toggles](docs/screenshots/all-players-graph.jpg)

In graph view, players currently on the roster show their chart immediately; everyone else collapses to just their name and a **Show Graph** button, so the page stays scannable while every player stays one tap away. Each graph plots cumulative counts over time: **Single games** played/won/lost (with a separate line per teammate combination in Teams mode) alongside **Tournaments** played/won/lost — a fixed blue/teal/violet palette that stays visually distinct from the single-games lines (and from each other) regardless of the active theme. Curves are smoothed and non-overshooting, with a dot at each real data point and a legend where every line can be shown or hidden individually — Lost lines start hidden by default to reduce clutter.

**Tap any dot** to pop open a small window right beside it: for a single-games or Tournaments dot, every opponent behind that point and the win/loss record against each ("vs Bob — 3 wins, 1 loss"); for a **Rating** dot (the standalone chart underneath, tracking that player's rating over the same period), the exact rating at that point, this player's own change from that game, and each opponent's own rating change from the same game, so it's clear who gained and who lost. Tap anywhere else to close it.

The horizontal axis always runs to "now," with graduations matching the period selected (hours for Today, days for a week/month, dates for a year). Every player's name shows their current [rating](#player-ratings) as a small badge, and each card shows how much that rating moved in the selected period (e.g. "▲ +18").

## Individual player page

![One player's stats page, with graph](docs/screenshots/player-stats-page.jpg)

Tap a player's name (or their small icon button) anywhere in the app to open their own page. A dropdown right in the header lets you jump straight to any other known player without a trip back to All Players.

- **Stats synopsis** — current rating and how much it's moved this period, single-games wins/losses/win %, and Tournaments played/won/lost, for Today, This Week, This Month, This Year, or All Time.
- **Head-to-head** — win/loss record against every opponent they've faced.
- **Graph** — the same cumulative chart (and click-to-reveal dot tooltips) used on the All Players page, scoped to just this player, plus their Rating chart.
- **This Session (Live)** — what they've done in the game currently in progress.
- **Session History** — every past saved session, expandable into the individual games played.
- **Export Stats** saves the current live session into their permanent history; **Reset Stats** clears just this player's saved history (their name stays on the All Players list if they're still on the roster or have unsaved games; their rating is unaffected — it lives in its own store).

## Player ratings

Every player has an automatic, Elo-style rating inspired by the scale [FargoRate](https://fargorate.com/) publishes — the rating system behind USA Pool League and most competitive USA leagues. It's a roughly 0–900 scale where a 100-point gap between two ratings works out to about a 2:1 expected win ratio, doubling every 100 points (so 200 points apart is ~4:1, 300 is ~8:1). New players start at **400**.

- The rating shows as a small badge next to a player's name everywhere a name appears — the roster, the scoreboard, tournament match cards, All Players, and the player stats page.
- It updates automatically after every credited game (main scoreboard or a tournament rack), including team games (each side's average rating is used for the win-probability calculation, and the resulting change applies equally to every member of that side). New/lightly-rated players move faster for their first 20 games, then more slowly once established.
- Click a dot on the Rating graph (All Players or the player stats page) to see exactly what happened at that point — see [All Players](#all-players--career-stats).
- **There's no way to edit a rating by hand.** It only ever moves as a result of recorded games.
- Ratings live in their own name-keyed store, separate from career stats, so they survive a player being removed from the roster and are unaffected by Reset All Player Stats. They're included in the full data backup/import.

This is a from-scratch implementation matched to FargoRate's *published* odds and scale — not a reverse-engineered clone of Fargo's own algorithm, which recomputes every player's rating together in a proprietary daily global optimization and isn't something that can run client-side in a static app.

### Fargo Fair-Match races

With **⚖️ Use ratings to balance the race** on, the underdog's race is shortened from the rating gap so the match is close to a coin flip. Turn on **Use real FargoRate ratings** on the Contact Sheet and link players to their Fargo IDs there (🔎 Find on Fargo, or enter the ID): when every player in the match is linked, the race comes from FargoRate's own fair-match chart instead (the FAQ on fargorate.com, "What does a particular Fargo Rating difference mean?"). There, the two races are in the same ratio as the games each player is expected to win: the weaker player's race is the stronger player's divided by 2 for every 100 points, rounded to a whole game. In a race to 9 that's 9–8 at a 17-point gap, 9–5 at 100, 9–2 at 200 and 9–1 at 317, FargoRate's published table. The board says **⚖️ Fargo Fair-Match** and each card shows the Fargo rating it used ("Race to 5 · Fargo 500"); anyone not linked, or FargoRate off, and it's this app's own ratings as before. Tournaments with balanced races do the same, match by match.

FargoRate doesn't publish a file format for sending results in (leagues enter scores in its League Management System, tournaments go through its own tools), so there's no FargoRate export, and nothing is ever sent to FargoRate. The app only looks players up.

## 💾 Back up now, on a computer

After the file's name, **"Where should the backup go?"**: **☁️ Google Drive - the linked folder** (when a Drive folder link is set and this computer can reach it), **☁️ Google Drive - <account>** for each Google Drive this Mac syncs with Google Drive for desktop (into My Drive › Pool Master Counter Backups - no link needed), **📤 Share…** (the computer's share menu) or **⬇️ Downloads**. With no Google Drive on the computer, **☁️ Google Drive (drop it in on the web)** downloads it and opens drive.google.com to drag it in. Phones and tablets: the share sheet, as before.

## Sound

Every sound is synthesized on the fly with the Web Audio API — no audio files, nothing to download. A win or loss plays a short tone; reaching a race-to-N milestone (a regular session or a bracket Tournament) plays a bigger fanfare: the full 30-note main theme of Beethoven's 9th Symphony ("Ode to Joy"), pitched low and drenched in a synthetic reverb tail for a deep, triumphant feel, starting about a second after the win is announced so it doesn't step on the announcement itself.

### 🎬 Recording on the website

On poolmastercounter.com in **Chrome or Edge on a computer**, 🎬 Record opens the same recording page as the Mac's, in a tab of its own: the camera, 🔍 zoom and 🎥 follow, ⏺ ⏸ ⏹, ⭐ Mark / ✔ Finish, 🎯 Auto cue, 🎱 game marks, the cues list and 🗑 Delete. It talks with the scoreboard in the other tab just as on the Mac. The browser saves the video itself, so there's no server:

- **📁 Choose a folder** once (Movies is a good choice: a "Pool Master Counter" folder is made inside it, the Mac's own). The files are the same as the Mac's: a folder per recording with `session.json` and `part-001.mp4`..., then `cues.json`. Chrome asks to allow the folder again on a later visit, unless you pick **"Allow on every visit"**.
- **Nothing is lost if the tab closes**: the file being recorded is kept in the browser as it comes, and written to the folder when it ends (every 10 minutes, ⏸ or ⏹), or the next time the page opens.
- **🗑 Delete** moves a recording to **Deleted recordings** inside that folder, from where you can put it back or empty it yourself.
- **Clips are cut by the browser too**: ⬇ Export, 📌 Save, 📤 Share, 🏆 Winning shots and 📁 daily cue folders. Like ffmpeg on the Mac, it copies the frames without re-encoding, so a clip takes a moment, and a clip that crosses into the next 10-minute file is joined into one. They land in `Clips/` (or the day's folder), and old recordings are cleaned up (Keep recordings) after their cues are saved as clips.
- **🔍 Finding the last shot** works too: the browser decodes the recording with its own video decoder and runs the Mac's same shot-finding code (about 13 s per win for 1080p, against a few on the Mac). What it finds is kept in the recording's `scan.json`, the same file the Mac uses, so neither looks twice.
- **The Mac's recordings** in the same folder can be cut and looked through from the website too.
- **🎞 One video** too: score cards with the rolling score and Ratings, captions, 🧊 3D scenes, 🐞 debug, with sound. The browser decodes each clip, draws every picture with what goes over it, encodes it again (H.264 and AAC) and writes the video into `Highlights/` as it goes. About 5 times faster than real time for 1080p on a Mac; the file's index sits at its end, which every player reads.

Safari, an iPad, or any browser that can't save to a folder keeps the in-app **🎬 Record this session**.

### ☑ Clips, together

A checkbox on every cue - on the Mac's Cues page and in this device's own recordings - and a bar above them: **☑ All**, **🗑 Delete** (asked twice), **⬇ Export** (each cut out and downloaded), **📌 Save (keep forever)** (cut out and kept for good: never cleaned up, and it stays - with its clip - when its recording is deleted; 📌 on its row) and **📤 Share** (the device's share menu - on an iPad the share sheet: a first tap gets them ready, "📤 Share now" opens it, as Safari asks).

### 🐢 Slow motion and 📁 daily cue folders

- **Slow motion**, to look at a foul: under the player (the Mac's Cues page and recording page, and this device's own recordings) - **1×, ½×, ¼×, ⅛×**, kept from one clip to the next, and **◀ 1 frame / 1 frame ▶** (paused, a frame at a time). On the Mac, keys too: **,** and **.** a frame back / on, **s** slower (1 → ½ → ¼ → ⅛ → 1).
- **📁 A folder of each day's cues**, in the recordings folder (Movies › Pool Master Counter): **"Pool Master Cues 2026-10-29 Jo - Kim - Lee"** - everyone on that day's cues, A to Z (a long night: "+ n more") - with each ⭐ cue cut out as a clip (not the 🎱 game marks). A day is made once it's over (looked at every hour, the last 14 days); **📁 Make today's folder now** on the Cues page does it at once, **↻ Bring up to date** adds what's new (renaming it if someone new came). **🗑 Delete** (asked twice) sends it to the Trash - and it isn't made again on its own (deleted in the Finder: the same); 📁 Make it brings it back.

### 🎱 Game marks

While a recording runs (the Mac's 🎬 Recording page or this device's own), every new game - a rack or a game won, a new game started - drops a **🎱 game mark** on it: "🎱 Game 4 · 8-Ball · Kim v Jo", the moment the game started. They're **blue**, apart from your **⭐ cues (gold)** - blue lines on a recording's timeline and blue rows in the cues list (with a legend), ▶ to play from the start of that game. A game mark is a moment, not a clip: nothing to export, it never goes in a highlight reel, and it doesn't hold back the "keep recordings N days" clean-up.

## ✨ Tonight's highlights

☰ › **✨ Tonight's highlights** makes a reel of the night from the recorder's cues (the ⭐ button, the "/" key, voice "mark", Auto cue) — on the Mac's recorder or this device's own 🎬 Record this session.

- **The best moments first**: each cue is matched by time to what the scoreboard recorded around it — a race won, a rack won, a break-and-run or another rack tag (when events are tracked), a long run — and the best go in until the reel is about a minute long, then play in the order they happened. **The whole night**, or **one player's minute**.
- **Only players who said yes**: everyone on tonight's cues is listed with a "says yes" box (kept with their contact, and in backups). A clip with anyone on it who hasn't said yes is left out — and the sheet names who.
- **A small score bug** burned into each clip (the race as it stood, the game, why it's in: "Kim 2 – 1 Jo · 9-Ball · 🏆 Kim wins the race"); **16:9** (TV) or **9:16** (phone), the picture filled and centred; **sound off** unless ticked.
- **On the Mac** ffmpeg cuts and joins it (the reel lands in Movies › Pool Master Counter › Highlights); **on the iPad** the device's own recorder cuts each clip and the reel is played into a picture and recorded as it plays — about as long as the reel takes. Then **📤 Share** or **⬇️ Save**.

## Today's Notes & Day Report

![Today's Notes panel, with a saved note and rating badges visible on the scoreboard](docs/screenshots/day-notes.jpg)

A free-text box on the main page for jotting down anything about today's live play — who's on fire, funny moments, anything worth remembering. It saves automatically as you type, keyed to the calendar date.

**Copy Report**, **Email Report**, and **Text Report** each build the same plain-text day synopsis — every player who played today with their win/loss record and rating movement, the total games played and which game types, and your notes — then copy it to the clipboard, open it in a pre-filled email, or open it in a pre-filled text message, ready to send as-is. The report is built from a merge of live and saved sessions for today's date, so it stays accurate even if "New Game" was used earlier the same day.

## 💰 Gambling: balls left, wins and debts

In **🏁 After the game** (also **☰ Menu › 💰 Gambling**; a box of its own in **🧩 Select App Features**, on in Full, off in Basic), for the players who play for money:

- **💰 Who plays for money**: tick them. A game counts only between two ticked players, so everyone else's games at the club stay out.
- **⚙️ The prices**: **✓ Count balls left hanging** and what a ball costs ($1), and what a win is worth at each game: $1 (one point) at 8-Ball and the others, $5 at 9-Ball and 10-Ball (balls aren't counted at 9-Ball, 10-Ball or Snooker). **Other games** holds the rest; and the money sign ($, €...). Every game between ticked players counts, from the very first one, so the whole history of balls left is there; **Count the games from** a day counts only the games from then on (**↺ All games** clears it), and a list with nothing in it says why.
- What each game costs: its loser owes its winner the win plus the balls left hanging. A team game, or one with several beaten: each player on the losing side owes the price, split evenly among the winners.
- **💸 Debts**: **Who owes** ▾ **to** ▾ shows the debt between the two (or one player against everyone). **✅ Debt paid** records the whole debt as paid; **💵 Paid amount** records what was typed (more than the debt asks first). Every pair's debt is listed under them, the largest first, with the wins and balls behind it.
- **📜 History**: the games and payments between the two, newest first, with what each one moved and the debt after it. A game's **balls left** can be put right there (it changes the saved game itself, everywhere), a game can be left out (**Counts** unticked), a payment removed. **📈 Show it as a graph** draws the debt through time.
- **🔎 Find a name**: a fuzzy search over all of it (accents, case and spaces aside; "lc" finds Luc). A name found, tapped, shows that player's debts.
- With **🧩 Balls left** off, a rack between two ticked players still offers its balls left after the win.

**☁️ In a Club** (the website, signed in, a Club picked) the panel is the Club's, kept on its server: each player sees only the games and payments with their own name; the Club's owner and managers see everyone's and set the prices, who plays and a game's corrections (balls left for the money count, or left out - the game itself stays as recorded); payments are recorded by a manager or by one of the two players. Super managers pick a Club, or every Club, under 🏛 Club ▾. Without a Club, it's kept on this device and goes in every backup (merged, both devices' payments are kept). The money rules live in `js/lib/gambling.js` (unit tests in `tests/unit/gambling.test.js`).

## Help & Guide

![The Help & Guide overlay, open on the Main Page section](docs/screenshots/help-guide.jpg)

Tap **❓ Help** — it's on every page (the main page, the Setup Wizard, All Players, Tournament, and the player stats page) — to open a single guide covering every feature on every page. It's contextual: opening it jumps straight to the section for whatever page you're currently on, with a jump-nav to browse the rest. The title, intro, and nav stay pinned at the top while you scroll through a section.

## Focus Mode

The scoreboard is the home screen: the app always opens on the board (Focus Mode). Its top bar has **☰ Menu**, **🔍 Show all** (the full page - **🎱 Back to the board** returns), one line saying what's being played ("8-Ball · Race to 5 · Winner stays"), **↩ Undo** and **🎱 Game**.

- **🎱 Game** holds everything about the game: game type, target, race, rotation (with 8/9 alternate and 8/9/10 ready to pick), Winner Stays, teams (split A/B automatically), timer, shot clock and practice (not saved). Nothing changes until **Apply**, and the banner says what did.
- **☰ Menu** holds everything else: ▶️ New game, 🌙 End night (tonight's standings, MVP, best run, matchups and rating changes, one Share - text plus an optional picture card, never a backup - and the night archived), **📋 Standings** and **🔍 See all (the full page)** straight from its first page (**🎱 Back to the board** returns), Players, Tournament, League, Stats, Day Report, Backup & Restore (the resets are in there too), Camera, Recording, ✨ Tonight's highlights, Voice, Challonge, Help, Theme and Language - and under More, the Setup Wizard and Multi Tables.
- Each card is the name, the score, then a big **+**. A points game also has a small round − for a point taken back; undoing is ↩ Undo's job. **⇄** on a card swaps that player for someone on the bench (or someone new). The cards' drag handles only show in **☰ Menu › Players › Arrange the seats**. A card lights up for the shooter, and for a player on the hill.
- **🎱 Balls left**: after a rack or a points game is won (not 9-Ball, 10-Ball or 15 Ball Rotation), the banner opens a "Balls left on the table" row by itself - type it on the **number pad** ("1" "2" = 12, up to 15) and press **Enter**, or use − / + and **✔ OK**; Escape (or waiting) closes it. The number pad selects players again as soon as it's closed.
- **🔄 The game rotation's timeline** is on the board, under the top bar, while a rotation runs: the games in order with the one being played lit ("**8-Ball** → 9-Ball → 10-Ball"), a dot for each game until the next change, "8-Ball (1 of 3 games)", and ◀ / ▶ to move it by hand ("Change game every" is in 🎱 Game).
- **🔄 Game changes** in a rotation get a big popup ("Rack them for **9-Ball**", the rotation with this game lit, what comes next) - once the balls left are in; **Enter** or **Let's go!** closes it.
- **⏹ Stop a race early** (☰ Menu › ⏹ Stop the race…, while one is on) or a tournament (⋯ More › ⏹ Stop and pick the winner): who wins - **No winner**, **Most games won** (racks, in a tournament) or **In Fire 🔥** (the hottest run of wins right now; a tie wins together) - and **who decides**: All players, or one of them. It then ends as a won one would (the race-won screen, archived; the tournament's champion and placings), marked "⏹ Stopped early by Kim - in fire"; no winner: it just ends. The Day Report says **"Interrupted results by Kim: Jo wins the race to 5 (in fire)"**.
- **Winner Stays**: the switch is on the board, under the top bar, whenever a third player is on the roster (also in 🎱 Game and the Players section). Two at the table, the rest in line. 8-Ball, 9-Ball, 10-Ball, Straight Pool, One Pocket and Snooker are two at a time - with three or more marked Playing, Winner Stays goes on by itself (the banner says so), so a rack only ever gives a result to the two who played it. The board shows the winner's streak ("🔥 Kim: 3 in a row") and who's next; seat changes are said in the banner. There's no race by default - pick **Race to n** with it in 🎱 Game for a race for each pairing (the first to it stays) - and an optional "most wins in a row".
- **🏁 Two races at once**: someone new sits down in the middle of a race (⇄, or Playing in the roster) - the app asks: 🏁 race 2 with them (v whoever stays), they wait their turn, or they join this race. Race 1 then waits with its score, and whether the newcomer is at the table decides which race the board scores (each its own wins and race-to; the top bar shows the other one's score). The first one won ends as any race does - the race-won screen, the stats - and then everyone plays the other one with Winner Stays: the winner stays, the next in line comes in (the newcomer first), the loser goes to the back, and its score is kept - one race for the whole line (the wins add up, never back to 0 - 0) until someone reaches it; ↩ Undo this win brings both back.
- **Teams**: whoever's playing (with Winner Stays, the line too) is split into as many teams as there are pairs - A, B, C... in turn (four players: A, B, A, B; a player's 🏷️ team name doesn't pair anyone). With three teams or more at a two-player game, **Winner Stays for teams**: two teams at the table, the losing team goes to the back of the line and the next team comes in (the streak and "Next up" on the board, 15 Ball Rotation can still have every team at the table with Winner Stays off). **Each pair is a team of its own**: its wins are kept under its players - change partners (Rotating Teams, a sub) and the card shows that pair's own score (0 if they haven't won together yet), and theirs comes back when they play together again; the standings list every pair. One card per team, headed by its players in big type ("Bob & Luc", with "Team A" small under it) - "Bob & Luc 3 – 2 Kim & Jo" above them - with one number and one big **+**; **Credit** (or the keypad's numbers) picks who potted the winning ball, if you want to.
- With nobody playing yet, the board offers **▶️ New game**. Players added in the Setup Wizard are Playing straight away.
- **First launch** is one screen: two names (or Player 1 / Player 2), the game (8, 9, 10, Straight Pool, One Pocket), the race (5) and **▶️ Start** - straight to the board, with three tips the first time (+, ↩ Undo, 🎱 Game). Under it: more setups (the wizard: tournament, league, 3+ players, teams) and **Restore a backup**. No email, phone or rating is asked - a player's page has **📇 Email & phone** for later.

## 🧩 Select App Features: Basic or Full

**⚙️ Quick settings › 🧩 Select App Features** (or ☰ Menu - a panel on the full page; called 🧩 Features until 2026-12-29) shows only what you use - for someone who just wants to keep score without learning anything. **⚙️ Quick settings › 🧰 Full features** (there whenever something is hidden) brings everything back in one tap.

- **🌱 Basic** (chosen with a usability test - a 62-year-old who hates computers, on a phone and a tablet): the board (names, the score, +), ↩ Undo, 👥 Players with 🎱 Winner Stays, ✏️ Fix a score, ▶️ New game, 🌙 End night (who won tonight) and 💾 Backup & Restore. No full page: ⚙️ Quick settings holds ☰ Menu, ↩ Undo, ✏️ Fix a score, ▶️ New game, 🌙 End night and 👥 Players; ☰ Menu has New game, End night, 🧩 Features, Backup and Help. No balls-left question after a win, no tips, the race in the title not typed, a tap on the big number wins nothing.
- **🧰 Full**: everything, as the app has always been - the default, for a device already in use and (for now) for a new one too.
- **A box per feature** (35), in six groups: At the table (👥 Teams, 🎱 Winner Stays, 🔄 Game rotations, ⏱️ Shot clock, ⏰ Timed session, 🧪 Practice, 🎯 Breaks, fouls & innings, ⚪ Balls left, ✏️ Fix a score, 🏁 Race extras - Stop a race early, two races at once, 🎛️ Game settings - 🎱 Current game settings, the race typed in the title, more games on the first screen, ➕ Board extras - number-pad numbers, ⇄, the game clock, the race-won details, a tap on the score winning the rack), Scores & stats (📋 Standings, 🕘 Recent games, 🔢 Ratings, 🏆 Leaderboard, 📈 History graphs, 📊 All players & player pages), Reports (📝 Day report, 🌙 End night, 🧊 The night in 3D, 🤖 AI take), Tournaments & leagues (🏆 Tournaments, 🏅 Leagues, ☁️ Challonge, 🎯 Multi tables), Camera, video & voice (📷 Camera, 🎬 Recording & cues, 🎤 Voice Control, 🔊 Audio Score), People & data (📇 Contact sheet, 🧙 Game setup wizard, 💾 Backup & Restore, 🔍 The full page, 🎨 Theme, language & sounds, 💡 Tips). Changing a box after picking Basic or Full makes it **✏️ Custom**.
- **Off means hidden, never deleted**: a feature's buttons, panels, ☰ Menu and ⚙️ Quick settings items, help lines, keys ("/" "*" for cues, 7 / 8 / 0 for the camera, "." to talk) and voice sentences go; its data stays exactly as it was, and switching it on again brings it all back. A hidden camera isn't started; a hidden Audio Score doesn't speak.
- **A session switch that's on stays on the screen** until it's turned off (Teams, Winner Stays, a rotation, the shot clock, a timed session, Practice, breaks & fouls) - so hiding never strands one; its box says "On in this session".
- This device's own choice, like the theme, and kept in a backup with it. In `js/app.js`, `BASIC_FOR_NEW_VISITORS` (one line, near the top) makes a new visitor start on Basic.

## Backup, import/export & data safety

![Backup & Transfer panel, expanded](docs/screenshots/backup-panel.jpg)

By default everything lives in the browser's local storage on that one device, and the Backup & Transfer panel (top of the page, tap the chevron to expand) is how you move data around or protect it. Signed in with a free account, a device can keep its data in an online **Club** instead (☰ Menu › ☁️ Where your data lives): every device signed in to it stays in sync, and each member has a role - owner, manager, game starter or player (`docs/sessions-api.md`). The panel:

- **Export All Data** downloads one JSON file containing the full picture: the live session, every saved player list, every saved rotation, every player's career stats, and every player's rating (current number plus full history).
- **Import Data** reads that file back in. If the device is brand new (no players yet) it adopts the backup as-is; otherwise it *merges*: career stats, saved lists, and ratings are combined without double-counting games already known on both sides (a rating's history is unioned and its current value recomputed from the merged, time-sorted history), new players (including anyone who only appears inside an imported saved list) are added to the roster, and the game currently in progress is left untouched.
- **Reset All Player Stats** clears everyone's saved career history (not the live session). It always downloads a full backup first and asks for confirmation, since this can't be undone otherwise.
- **Reset Player Lists** clears every saved player list from the "Load Player List" dropdown, the same way: backs up first, asks for confirmation, and the backup can be restored later with **Import Player Lists**.

## Names are case-insensitive

"Bob" and "bob" are always treated as the same person. Typing a name that matches someone already known (on the roster, in career stats, or in unsaved game history) reuses their existing capitalization instead of creating a second, fragmented player; a brand-new name gets its first letter (and the first letter of each word) capitalized automatically. If two entries already existed under different casing before this behavior shipped, the app quietly merges their history back together the next time it loads.

## Data & privacy

All data — players, stats, rotations, tournaments, everything — stays in the browser's storage on the device you're using, unless you sign in and choose an online Club. A few things do leave the device, and only when you use them:

- **An online Club** keeps its data in our online database, for its members: contacts are readable by its owner and managers only, and API keys, tokens and places never go online.
- **🎤 Voice commands** use the browser's own speech recognition, which sends what you say to Apple (Safari) or Google (Chrome) to be turned into text.
- **The camera** (shots, cue sticks, balls) runs on the device, or on your own computer's server on your own Wi-Fi. It doesn't tell who anyone is and keeps nothing about anyone (player recognition and its appearance samples were removed on 2026-12-10). The empty-room photo and the table's calibration stay on the device.
- **Recordings** stay on the device (or your computer) until you save or share them. Sound is off unless you turn it on, and the first recording on a device asks you to tell everyone at the table — with a printable "Camera in use" sign.
- **Your computer's server** (the desktop app) only answers devices paired with the code it shows — see `server/README.md`.
- **📊 Usage tracking** sends which buttons, screens and settings get used, and which games are played, to the app's Google Analytics — never names, scores, notes or anything typed. **Backup & Restore › 📊 Usage tracking › Turn off** stops it on a device. See `docs/usage-tracking.md`.
- **Sharing a report, Google Drive, Challonge and FargoRate** send what you choose to share to those services. A report's attached backup (off unless you turn it on) leaves out contacts, camera data and photos.

Clearing your browser's site data for this page, or switching devices/browsers, starts fresh unless you've exported and imported a backup first.

## Running it

This is a static site — no build step or dependencies.

- **Locally:** open `index.html` in a browser, or serve the folder (e.g. `python3 -m http.server`) and visit it.
- **Online:** enable GitHub Pages for this repo (Settings → Pages → deploy from the `main` branch) and it's live at `https://<username>.github.io/Pool-master-counter/`.
- **Desktop app (no setup):** for the "Multi Tables" feature (formerly "Group Session") (a second phone on the same WiFi joining a live scoring session) and the camera on a separate phone (see `server/README.md` for both), download a portable, zero-install binary from [Pool-master-counter-releases](https://github.com/lucas1313-git/Pool-master-counter-releases/releases/tag/desktop-latest) — no git, no Node, no terminal. It also generates its own HTTPS certificate automatically on first launch, so the camera page works with no mkcert/cert setup either. These are built by `installer/` (a self-contained subdirectory, same pattern as `server/`) whenever the `release` branch (below) is pushed, so `main`'s own dependency-free footprint described above is unaffected. Published to that separate public repo, not this one, so the download links keep working while this repo is private.
- **The camera (optional, LAN-only):** a phone mounted over the table watches the shots, the cue sticks and the balls (Straight Pool credits, the recordings' winning shots and 🎥 Follow the shooter) - it doesn't tell who anyone is - running the relay server above with HTTPS enabled; see `server/README.md`'s own section for setup and mounting the phone.

Three other branches exist alongside `main`:

- **`stable`** — a snapshot of `main` at known-good points, fast-forwarded only when explicitly requested. Same unminified source as `main`.
- **`release`** — a minified build (JS via `terser` with compress+mangle, CSS via `rcssmin`) of the latest `main`, rebuilt from scratch each time rather than diffed, since it's purely derived output. Terser also renames every local identifier to a short, meaningless name, which is safe here since the whole app is one self-contained IIFE with no global `window.*` API surface. Pushing this branch is also what triggers the desktop app build (`.github/workflows/build-desktop.yml`), so the shipped binaries always come from this minified/mangled snapshot rather than directly from `main`.
- **`tests`** — the browser test suite described below. It never touches the app's own dependency-free footprint on `main`.

## Testing

A full Selenium/pytest browser test suite lives on the [`tests`](../../tree/tests) branch — it drives the real app in headless Chrome against its own static file server (no build step, matching how the app actually ships), on a clean `localStorage` per test. It's kept off `main` so the shipped app stays exactly as dependency-free as described above; only the test suite itself needs Python packages.

Coverage includes cold boot, scoreboard scoring/win-detection/undo/the milestone overlay, all 10 themes (including the graph-background-color fix), the All Players bar/graph views (including a regression test for the graph-overflow fix), the Player Stats synopsis/switcher/dot tooltips, a full bracket Tournament played to completion, and the no-stats-mode persistence guarantee. See `tests/README.md` on that branch for setup and run instructions.

## Project structure

- `index.html` — markup for every view: the main scoreboard, the Setup Wizard, the Tournament page, the All Players page, and the individual player page
- `css/style.css` — responsive, touch-friendly styling, theme colors, and layout for every panel and overlay
- `js/app.js` — all app state, localStorage persistence, sound synthesis, and UI logic (single IIFE, no framework)
- `docs/screenshots/` — the screenshots used in this README
- `settings/` — a legacy data file from an earlier version of the app that stored data as JSON committed to the repo. The app never writes to it. (The old `players/` and `stats/` - early players' stats - were removed on 2026-10-30; nothing reads them.)
