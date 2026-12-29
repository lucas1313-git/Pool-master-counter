// ⌨️ Keyboard shortcuts - the list, one source of truth (2026-12-28, the owner: "build for me a keyboard
// navigation using command-[key] or ctr=[key] wich ever you think is best. I also need a checkbox at the top
// menu to 'Show keyboard shorcuts' when this is on, beside all titles you show the shorcut in smaller letters.
// mainly the navication should be for the most use settings, add player, current session, games rotations, all
// the folded sections related to the actual game, team assignment ... also make a printable help page for
// these shortcuts. i also need them for the tournament and league").
// The modifier: ⌃ Control on Apple (Mac, iPad - the browsers there keep ⌘ for themselves), Alt on Windows,
// Linux and ChromeOS (Ctrl is the browser's there). Never ⌘, never Shift, never Ctrl+Alt (AltGr on a French
// or German Windows keyboard). Letters are read from e.key, so the letter on the keycap is the one that counts
// on an AZERTY or QWERTZ keyboard too; the three "part" shortcuts (1 2 3) from e.code, so a French keyboard
// needs no Shift for them.
// The scoreboard binds what each one does (js/app.js wireKeyboardShortcuts, KB_ACTIONS); shortcuts.html
// prints this same list; the Help window's ⌨️ section reads it too. Adding a shortcut = one row here, one
// action in app.js and data-kb="<id>" on its button: the badge and the printable page follow.
(function (root) {
  var nav = root.navigator || {};
  var isApple = /Mac|iPhone|iPad|iPod/.test(nav.platform || "")
    || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1) // (iPadOS says "MacIntel")
    || !!(nav.userAgentData && nav.userAgentData.platform === "macOS");
  var MOD = isApple ? "ctrl" : "alt";
  // ctx: board (the scoreboard page - focus mode or the full page), tournament, league, other (the rest of
  // the pages: leaderboard, all players, history...); key: a letter (matched on e.key, any layout) or
  // "1".."3" (matched on e.code Digit/Numpad); feature: there only with it shown (🧩 Features); label: the
  // words' key; note: a second line on the help page; change: not for a guest nor a Club player's device
  var REGISTRY = [
    { id: "help",         key: "h", group: "everywhere", ctx: ["board", "tournament", "league", "other"], label: "menu.help" },
    { id: "keys",         key: "k", group: "everywhere", ctx: ["board", "tournament", "league", "other"], label: "kb.title" },
    { id: "board",        key: "s", group: "everywhere", ctx: ["board", "tournament", "league", "other"], label: "kb.boardToggle", note: "kb.boardToggleNote" },
    { id: "menu",         key: "m", group: "everywhere", ctx: ["board"], label: "board.menu" },
    { id: "quick",        key: "q", group: "everywhere", ctx: ["board"], label: "board.quickSettings" },
    { id: "newGame",      key: "n", group: "boardKeys",  ctx: ["board"], change: true, label: "menu.newGame" },
    { id: "undo",         key: "z", group: "boardKeys",  ctx: ["board"], label: "undo.button" },
    { id: "fixScore",     key: "x", group: "boardKeys",  ctx: ["board"], feature: "fixScore", change: true, label: "menu.fixScore" },
    { id: "game",         key: "g", group: "boardKeys",  ctx: ["board"], feature: "gameSettings", label: "board.game" },
    { id: "endNight",     key: "e", group: "boardKeys",  ctx: ["board"], feature: "endNight", change: true, label: "menu.endNight" },
    { id: "voice",        key: "v", group: "boardKeys",  ctx: ["board"], feature: "voiceControl", label: "voice.sheetTitle" },
    { id: "players",      key: "p", group: "players",    ctx: ["board"], label: "board.players", note: "kb.addPlayerNote" },
    { id: "teams",        key: "a", group: "players",    ctx: ["board"], feature: "teams", label: "kb.teams" },
    { id: "winnerStays",  key: "w", group: "players",    ctx: ["board"], feature: "winnerStays", change: true, label: "kb.winnerStays" },
    { id: "session",      key: "c", group: "players",    ctx: ["board"], feature: "fullPage", label: "board.session" },
    { id: "rotation",     key: "r", group: "players",    ctx: ["board"], feature: "rotation", label: "rotation.heading" },
    { id: "zoneMenu",     key: "1", group: "page",       ctx: ["board"], feature: "fullPage", label: "zone.menu" },
    { id: "zoneSettings", key: "2", group: "page",       ctx: ["board"], feature: "fullPage", label: "zone.settings" },
    { id: "zonePost",     key: "3", group: "page",       ctx: ["board"], feature: "fullPage", label: "zone.post" },
    { id: "dayReport",    key: "d", group: "page",       ctx: ["board"], feature: "dayReport", label: "menu.todaysReport" },
    { id: "history",      key: "y", group: "page",       ctx: ["board"], feature: "recentGames", label: "menu.recentGames" },
    { id: "features",     key: "f", group: "page",       ctx: ["board"], label: "menu.features" },
    { id: "leaderboard",  key: "b", group: "pages",      ctx: ["board"], feature: "leaderboard", label: "menu.leaderboard" },
    { id: "tournament",   key: "t", group: "pages",      ctx: ["board"], feature: "tournaments", label: "menu.tournament" },
    { id: "league",       key: "l", group: "pages",      ctx: ["board"], feature: "leagues", label: "menu.league" },
    { id: "tNext",     key: "n", group: "tournament", ctx: ["tournament"], feature: "tournaments", label: "kb.nextMatch", note: "kb.nextMatchNote" },
    { id: "tResult",   key: "r", group: "tournament", ctx: ["tournament"], feature: "tournaments", label: "kb.recordResult", note: "kb.recordResultNote" },
    { id: "tNextUp",   key: "u", group: "tournament", ctx: ["tournament"], feature: "tournaments", label: "tournament.nextUpButton" },
    { id: "tBracket",  key: "b", group: "tournament", ctx: ["tournament"], feature: "tournaments", label: "tournament.bracketTvButton" },
    { id: "tPayouts",  key: "p", group: "tournament", ctx: ["tournament"], feature: "tournaments", label: "payouts.button" },
    { id: "tLate",     key: "l", group: "tournament", ctx: ["tournament"], feature: "tournaments", label: "tournament.lateButton" },
    { id: "tWithdraw", key: "w", group: "tournament", ctx: ["tournament"], feature: "tournaments", label: "tournament.withdrawButton" },
    { id: "tMore",     key: "m", group: "tournament", ctx: ["tournament"], feature: "tournaments", label: "tournament.moreButton" },
    { id: "tWalkIn",   key: "a", group: "tournament", ctx: ["tournament"], feature: "tournaments", label: "tournament.walkInButton" },
    { id: "lNext",     key: "n", group: "league", ctx: ["league"], feature: "leagues", label: "league.startMatchButton" },
    { id: "lResult",   key: "r", group: "league", ctx: ["league"], feature: "leagues", label: "league.resultHeading" },
    { id: "lLive",     key: "l", group: "league", ctx: ["league"], feature: "leagues", label: "kb.liveMatch" },
    { id: "lWeek",     key: "w", group: "league", ctx: ["league"], feature: "leagues", label: "league.nextWeek" },
    { id: "lReport",   key: "d", group: "league", ctx: ["league"], feature: "leagues", label: "leagueReport.button" },
    { id: "lTonight",  key: "t", group: "league", ctx: ["league"], feature: "leagues", label: "league.wizard.openButton" },
    { id: "lFocus",    key: "f", group: "league", ctx: ["league"], feature: "leagues", label: "league.focusModeButton" },
    { id: "lMember",   key: "a", group: "league", ctx: ["league"], feature: "leagues", label: "league.addMemberButton" }
  ];
  // The plain keys that were already there, for the help page only (js/app.js handleKeypadShortcut, js/voice.js;
  // record.html and js/cue-viewer.js for the recording and cues pages)
  var PLAIN = [
    { keys: "1 – 9", label: "kb.plainPick" },
    { keys: "+  −", label: "kb.plainScore" },
    { keys: "Enter", label: "kb.plainNext" },
    { keys: "Esc", label: "kb.plainEscape" },
    { keys: "Clear", label: "kb.plainClear" },
    { keys: ". (held)", label: "voice.holdHint", feature: "voiceControl" },
    { keys: "/  *", label: "kb.plainCues" }
  ];
  var RECORD = [
    { keys: "M", label: "kb.recMark" }, { keys: "F", label: "kb.recFinish" }, { keys: "/", label: "kb.recMarkFinish" },
    { keys: "A  *", label: "kb.recAuto" }, { keys: "P", label: "kb.recPause" }
  ];
  var CUES = [
    { keys: ",  .", label: "kb.cueFrame" }, { keys: "S", label: "kb.cueSpeed" }, { keys: "N", label: "kb.cueNew" },
    { keys: "←  →", label: "kb.cueSeek" }, { keys: "I  O", label: "kb.cueMarks" }
  ];
  // the groups, in the order the help page shows them (their words: kb.grp<Name>)
  var GROUPS = [
    { id: "everywhere", label: "kb.grpEverywhere" },
    { id: "boardKeys", label: "kb.grpBoard" },
    { id: "players", label: "kb.grpPlayers" },
    { id: "page", label: "kb.grpPage" },
    { id: "pages", label: "kb.grpPages" },
    { id: "tournament", label: "kb.grpTournament" },
    { id: "league", label: "kb.grpLeague" }
  ];
  var byId = {};
  REGISTRY.forEach(function (e) { byId[e.id] = e; });

  // the letter the key press means: e.key (the keycap's letter, whatever the layout), else the physical key
  function letterOf(e) {
    if (e.key && e.key.length === 1) return e.key.toLowerCase();
    var m = /^Key([A-Z])$/.exec(e.code || "");
    return m ? m[1].toLowerCase() : "";
  }
  // the digits 1-3 by their physical key, top row or number pad (a French top row says "&" for 1)
  function digitOf(e) {
    var m = /^(?:Digit|Numpad)([1-3])$/.exec(e.code || "");
    return m ? m[1] : "";
  }
  // exactly the one modifier down, nothing else (Shift up too): ⌃ on Apple, Alt elsewhere - so AltGr
  // (Ctrl+Alt) and ⌘ chords are never ours
  function modDown(e) {
    var count = (e.ctrlKey ? 1 : 0) + (e.altKey ? 1 : 0) + (e.metaKey ? 1 : 0);
    return count === 1 && !e.shiftKey && (MOD === "ctrl" ? !!e.ctrlKey : !!e.altKey);
  }
  // "" when the key press is no chord of ours, else "p", "1"...
  function chordOf(e) {
    if (!modDown(e)) return "";
    return digitOf(e) || letterOf(e);
  }
  // how it's shown: "⌃P" on Apple (the keycap's own sign), "Alt+P" elsewhere
  function format(entry) {
    var k = (typeof entry === "string" ? entry : entry.key).toUpperCase();
    return MOD === "ctrl" ? "⌃" + k : "Alt+" + k;
  }
  // for aria-keyshortcuts
  function aria(entry) {
    return (MOD === "ctrl" ? "Control+" : "Alt+") + entry.key.toUpperCase();
  }
  root.PMCKeys = {
    isApple: isApple,
    REGISTRY: REGISTRY, PLAIN: PLAIN, RECORD: RECORD, CUES: CUES, GROUPS: GROUPS, byId: byId,
    chordOf: chordOf, format: format, aria: aria,
    mod: function () { return MOD; },
    // (shortcuts.html opened from an iPad: told which modifier to show - ?mod=ctrl|alt)
    setMod: function (m) { if (m === "ctrl" || m === "alt") MOD = m; }
  };
})(typeof window !== "undefined" ? window : globalThis);
