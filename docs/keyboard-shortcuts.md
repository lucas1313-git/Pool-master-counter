# ⌨️ Keyboard shortcuts - the why

2026-12-28, the owner: "build for me a keyboard navigation using command-[key] or ctr=[key] wich ever you think is
best. I also need a checkbox at the top menu to 'Show keyboard shorcuts' when this is on, beside all titles you show
the shorcut in smaller letters. mainly the navication should be for the most use settings, add player, current
session, games rotations, all the folded sections related to the actual game, team assignment, and what ever you can
think of. also make a printable help page for these shortcuts. i also need them for the tournament and league."

## Where the code is

- `js/keys.js` - the list (one row per shortcut: its id, letter, group, screens, feature, words), the platform test,
  how a key press is read and how a shortcut is shown. Loaded by `index.html` and `shortcuts.html`.
- `js/app.js` `wireKeyboardShortcuts` and the block above it - what each id does (`KB_ACTIONS`), the one listener,
  the badges (`renderKeyBadges`), Help's ⌨️ section (`kbFillHelpList`), the box's setting (`KB_BADGES_KEY`).
- `shortcuts.html` - the printable page, built from the same list in the device's language (`js/camera-i18n.js`).
- `tests/probe_keyboard_shortcuts.js` - the browser check.

## The modifier: ⌃ Control on Apple, Alt elsewhere

The browsers keep ⌘+letter for themselves on a Mac and an iPad (⌘T, ⌘W, ⌘N, ⌘Q... and the editing habits ⌘A/C/V/Z/F/P),
and Ctrl+letter on Windows, Linux and ChromeOS - fewer than eight letters are usable either way. Control is free on
Apple (the browsers' chords are on ⌘), Alt is free on Windows in Chrome and Edge (Google Docs takes Alt+F/E/V... for its
own menus the same way). So one logical modifier: `ctrlKey` on Apple, `altKey` elsewhere, shown as `⌃P` (the keycap's
own sign) or `Alt+P`. Never ⌘, never Shift (Alt+Shift switches the input language on Windows), never Ctrl+Alt (AltGr
on a French or German Windows keyboard: Ctrl+Alt+E is €). Exactly one of ctrl / alt / meta must be down.

Known limits, said on the printable page: Firefox on Windows opens its menu bar on Alt+F, E, V, S, B, T and H before
the page sees them (Chrome or Edge there); ChromeOS takes Alt+1..8 for the shelf (the part bars can still be tapped).

## Which key is which

- Letters are read from `e.key` lower-cased: the letter printed on the keycap, so ⌃A is Teams on an AZERTY keyboard
  too (its physical `e.code` is `KeyQ`). `e.code` is the fallback when `e.key` is not one character ("Dead",
  "Process").
- The three part shortcuts (☰ Menu ⌃1, 🎱 Play settings ⌃2, 🏁 After the game ⌃3) are read from `e.code`
  (`Digit1..3`, `Numpad1..3`): a French top row says "&" for 1 without Shift.
- The same English mnemonic letters in every language; the badge beside the title teaches them.

## The rules

1. Nothing while typing in a box (a text field, a select, a textarea, an editable area - not a checkbox, a radio chip
   or a button). Escape stays what it was. Nothing on auto-repeat or mid-IME either. The one exception: a popup's own
   key closes it from its own name box too (⌃P put the focus there).
2. A feature hidden in 🧩 Features has no shortcut, no badge and no row on the printable page (`featureShown`).
3. Each shortcut lives on its screens: the board (focus mode and the full page), the tournament page, the league page,
   the other pages. The same letter can mean another thing on another screen (⌃N: ▶️ New game / ▶ Next match / Start
   the next table's match).
4. One popup at a time: with a popup open, only the key that owns it (it closes it), ❓ Help ⌃H and ⌨️ ⌃K run; the rest
   is swallowed, the popup comes first.
5. What would change the game follows the board's own guards: not on a guest's device, not on a Club player's device
   that may only watch (`change: true` rows, `kbMayChange`).
6. A chord that isn't ours - or isn't live now - is left to the browser (no `preventDefault`).
7. A second press of a panel's or a part's key folds it again when it is open and its title is on the screen. A
   shortcut that jumps to a panel puts the focus on its title, so Tab goes on inside it; 🎱 Winner Stays says on the
   banner what it did.

## The badges

`⚙️ Quick settings › ⌨️ Show keyboard shortcuts` (and the same box in Help's ⌨️ section) sets `html.kb-badges`, kept per
device in `localStorage["poolMasterCounter.keyBadges.v1"]` (a backup carries it like the theme). Every target carries
`data-kb="<id>"`; `renderKeyBadges` appends `<kbd class="kb-chip">` after the words - a sibling of the translated node,
never inside it, since a language change rewrites `data-i18n` text. A badge goes when its shortcut isn't live for that
element (↩ Undo disabled, a guest's ▶️ New game). Hidden on phones by the same `max-width: 600px and pointer: coarse`
query the app already uses - no keyboard there; shown on an iPad (a Bluetooth keyboard is common at the table).

## Adding a shortcut

One row in `js/keys.js` (a free letter in that screen's context - on the board I, J, O and U are free), one action in
`KB_ACTIONS` (`run`, and `when` / `toggleOf` / `close` as needed), `data-kb="<id>"` on its button. The badge, Help's list
and the printable page follow. Its 📊 usage event (`keyboard_shortcut`, `kind` = the id as a snake_case code word) needs
no change - `docs/analytics-events.md` lists the ids.
