# 📊 Usage tracking

What the app's features are actually used for, sent to Google Analytics, so you can decide what a lighter version keeps.

## On, off, or another ID

It's on by default with the site's own Tag Manager container, `GTM-TCHN9LWS` (since 2026-12-07; its GA4 event tag sends to the property `G-NJD8BS0WKW`, which the app used directly from 2026-12-05), built into `js/analytics.js` as `BUILT_IN`. A browser driven by a test (`navigator.webdriver`) never turns it on by itself.

**💾 Backup & Restore › 📊 Usage tracking**: **Turn off** stops it on that device. To send somewhere else, paste another ID and tap **Turn on**. Tapping **Turn on** with nothing typed goes back to the app's own ID.

- A **Tag Manager** container (`GTM-…`): the events go to its dataLayer, and its tags decide where they go (set it up once, below).
- A **Google Analytics 4** measurement ID (`G-…`): the events go straight to that property, nothing to set up in Tag Manager.

What a device has chosen, off or another ID, stays on that device and is never in a backup.

## What is sent

**The full list - every event (who beat whom, sign-ups, the app's actions...), its parameters and their
values, the custom dimensions and metrics, the key events and the Tag Manager changes - is
[analytics-events.md](analytics-events.md).** The first ones were:

| Event | When | Its own parameters |
|---|---|---|
| `page_view` | the page opens; each screen (Leaderboard, a player's page...) | `screen` (its name, never whose page) |
| `click_<id>` / `ui_click` | a button, link, tab, menu item or panel toggle is used (`click_` and its id, e.g. `click_board_menu`; `ui_click` for the code's own controls without one) | `control` (its id, `menu:` key or `words:` key), `area` (the panel or page round it), `opening` (a toggle: `yes` / `no`) |
| `setting_change` | a checkbox, a choice or a slider changes | `control`, `area`, `choice` (only a code: `on` / `off`, a theme, a language, a game) |
| `game_recorded` | a game is saved | `game_type`, `unit`, `target`, `team`, `rotating_teams`, `via` (`board`, `fix`, `tournament`), `mode` |

Every event also has `page` (index, cues, record), `screen`, and `page_location`. That is the page's address with the screen's name, never the part after `#` as it stands, since a player's page has their name there. Two user properties go with them: `app_version` and `ui_language`.

Never sent: names, player ids, emails, notes, anything typed, what a button says. A player is a code
(`player_ref`, `winner_ref`...), kept on the device; 📊 Usage tracking › **Show player codes** lists who
is who, on that device only. There's no referrer, no Google signals and no ad personalisation. `tests/probe_analytics.js` checks this.

## Tag Manager, once

The built-in container is set up from [analytics-events.md](analytics-events.md) (its "Tag Manager" section and JSON). For another container:

1. **Admin › Import Container**, choose `docs/gtm-container.json`, **Merge**, then **Rename conflicting** (it was written by hand: check what it shows before confirming).
2. **Variables › PMC - GA4 measurement ID** is already `G-NJD8BS0WKW` (the user's GA4 property, 2026-12-05). Change it there for another property.
3. **Preview** with the app open and an ID on: `ui_click` and the others should show, with the **PMC - GA4 app events** tag firing. Then **Submit**.

It brings in: a Google tag (no page view of its own), a trigger on the four events, one GA4 event tag sending each under its own name with the parameters above, and a variable for each.

## Google Analytics, once

The full set-up - custom dimensions and metrics for every parameter, key events, reports - is in [analytics-events.md](analytics-events.md). At least:

- **Admin › Data streams › your stream › Enhanced measurement: off.** The app sends its own page views and clicks. Left on, Google would add its own, with the browser's whole address (a player's name on their page).
- **Admin › Custom definitions › Create custom dimension** (event scope) for `control`, `area`, `screen`, `choice`, `game_type`, `via`, `team`, `mode`, `opening`. Without them, reports don't show these parameters.

## Reading it

**Explore › Free form**, with dimension `control` (or `screen`, `game_type`) and metric **Event count**. Filter on the event name `ui_click`. What's rarely or never used is what a lighter version can leave out.
