// js/lib/rating.js
// The rating rules: how a game moves its players' ratings, and every rating rebuilt from a list of
// games. Moved out of js/app.js as they were (2026-12-07, Clubs - docs/clubs-design.md "Ratings":
// one rating everywhere, computed by the server from every game with the app's own rules), so the
// app and the accounts server (accounts/src/rating.ts) rate a game the same way, to the point.
// Pure: no page, no storage, no app state - js/app.js calls it through PMCLib.rating (loaded
// before it), the unit tests (tests/unit/) and the server load it as a module.
//
// The scale: an Elo-style rating inspired by FargoRate's published behaviour - about 0-900, a
// 100-point gap is a 2:1 expected win ratio. New players start at DEFAULT_RATING. A player's first
// PROVISIONAL_GAMES games move fast (K_PROVISIONAL), then slowly (K_ESTABLISHED). Both players of a
// game move by the same amount, so a game never adds or removes rating points overall - except
// Rotating Teams (each player at their own speed) and a regular against a newcomer (the regular only
// a share of it, 20% to 100% by the newcomer's games - moveShare, since 2026-12-08). A longer game
// counts more (gameWeight).
//
// The data, plain JSON - the same shapes js/app.js keeps in localStorage:
//   book (the ratings) = { [name]: entry } - keyed by a player's name in the app (any case: "bob"
//     and "Bob" are one player - see findKey), by a player's id on the server (options.exact).
//   entry = { name, rating, gamesPlayed, history: [point] }
//     gamesPlayed is its own count (a history keeps only its last HISTORY_CAP points, and a rating
//     set by hand adds a point without counting as a game).
//   point = { ts, rating (after it), delta, fromGame: true (a game's) | reset: true (a reset) }
//     ts: the game's time (ISO 8601), the same on every player's point for that game.
//   game = { ts, winners: [name], losers: [name], team, rotating, weight }
//     winners / losers: the winning side and everyone it beat (a free-for-all: one winner, several
//     losers); team: a team game - the team wins and loses together; rotating: 🔁 Rotating Teams -
//     each player at their own speed; weight: how much it counts (gameWeight, leagueMatchWeight;
//     1 = a rack).
//   manual (a rating set by hand, kept in a replay) = { ts, manual: true, name, rating, reset }
//   change = { name, delta } - one player's move in a game, in the order the app makes them;
//     applied: { name, key (the book's key), delta, rating (after it) }.
//   options = { exact: true (keys are ids: matched exactly, not as names), historyCap }
//
// The functions:
//   expectedScore(a, b), kFactor(gamesPlayed), moveShare(games, opponentGames) (rules: its floor),
//   gameWeight(gameType, target, unit, typeUnit),
//   leagueMatchWeight(league, match) - the math;
//   pairK, pairwise, multiWay, team, rotatingTeams, gameChanges(book, game) - a game's changes,
//     read from the book (not changed);
//   findKey, entryFor, bump, applyChanges, rateGame(book, game) - into the book;
//   setRating, revertGame, revertSince, retract - a rating set by hand, a game taken back;
//   consolidateCaseVariants(book) - "bob" and "Bob" made one;
//   replay(events, options) -> { ratings, rated, games } - every rating from nothing, the games in
//     time order (what the server keeps, and the app's "Recompute all ratings").
(function (root) {
  "use strict";

  var DEFAULT_RATING = 400;
  var PROVISIONAL_GAMES = 20;
  var K_PROVISIONAL = 24;
  var K_ESTABLISHED = 8;
  var HISTORY_CAP = 500;

  var hasOwn = Object.prototype.hasOwnProperty;

  // ---------- names (the same as js/app.js's normalizeNameKey / capitalizeName) ----------

  // "Bob" and "bob" are the same person, and so are "José" typed as one character or as e + accent
  // (a Mac file can bring that), or "Jo  Bob" with two spaces.
  function cleanName(name) {
    var text = String(name || "");
    if (text.normalize) text = text.normalize("NFC");
    return text.replace(/\s+/g, " ").trim();
  }
  function keyOfName(name) {
    return cleanName(name).toLowerCase();
  }
  // The first letter of every word up ("bob smith" -> "Bob Smith"), the rest left alone ("McDonald").
  function capitalized(name) {
    return cleanName(name).replace(/\S+/g, function (word) {
      return word.charAt(0).toUpperCase() + word.slice(1);
    });
  }

  // ---------- the math ----------

  // Win probability for A over B given the two ratings - a 100-point gap is a 2:1 expected win
  // ratio, FargoRate's published scale (the same as js/lib/race-math.js eloExpectedScore).
  function expectedScore(ratingA, ratingB) {
    return 1 / (1 + Math.pow(2, (ratingB - ratingA) / 100));
  }

  // New/lightly-rated players move faster (a "provisional" period) so a handful of games can
  // correct a bad starting estimate quickly; once established, ratings move more slowly - the same
  // shape FargoRate describes, simplified to a two-step K-factor instead of a continuous blend.
  function kFactor(gamesPlayed) {
    return gamesPlayed < PROVISIONAL_GAMES ? K_PROVISIONAL : K_ESTABLISHED;
  }

  // 🛡 A regular against a newcomer (2026-12-08, the owner: "if there is a new player, the q-score varies a lot to
  // figure out how good this person is, but should this influence the score of established players? ... i am
  // thinking that the establised player should not be penalized to lose to a new person" - then "instead of 0% we
  // could do 20% of what a normal win/loss would be"): a player with PROVISIONAL_GAMES games or more moves by only a
  // share of what the game would move them while their opponent is still finding their level - rules.newcomerFloor
  // (20%) against someone with no games yet, rising in a straight line to all of it once the opponent has
  // PROVISIONAL_GAMES games (10 games: 60%). Wins and losses alike, so nobody farms newcomers either. The newcomer
  // moves as before - their rating still finds its level fast. A game against a newcomer no longer adds up to zero
  // (like Rotating Teams). rules is the one knob, read at every game: the tests that compare with the app as it was
  // before this rule (tests/probe_rating_lib.js, accounts/test/workers-rating.ts) set it to 1.
  var rules = { newcomerFloor: 0.2 };
  // the share of a game's move a player gets, by their games and their opponent's (a side's: averaged)
  function moveShare(gamesPlayed, opponentGames) {
    if (gamesPlayed < PROVISIONAL_GAMES || opponentGames >= PROVISIONAL_GAMES) return 1;
    var floor = Math.min(1, Math.max(0, rules.newcomerFloor));
    return floor + (1 - floor) * Math.max(0, opponentGames) / PROVISIONAL_GAMES;
  }

  // How much one result moves ratings: a rack is 1; a longer game - a game of several racks, a
  // Straight Pool game (about 14 balls a rack) - counts more, by the square root of its racks (only
  // who won the whole game is known, not every rack), at most 3 times a rack.
  // unit: the game's own ("rack", "points", "balls"); typeUnit: its game type's usual one, for a
  // game saved without a unit (js/app.js's GAME_TYPES).
  function gameWeight(gameType, target, unit, typeUnit) {
    var u = unit || (target === 1 ? "rack" : typeUnit || "rack");
    var racks = 1;
    if (u === "rack") racks = target || 1;
    else if (gameType === "straight") racks = (target || 0) / 14;
    return Math.sqrt(Math.max(1, Math.min(9, racks)));
  }

  // A league match is rated once: its racks played (APA 9-Ball scores points - about 10 a rack).
  function leagueMatchWeight(league, match) {
    var played = (match.scoreA || 0) + (match.scoreB || 0);
    var racks = league && league.format === "apa9ball" ? played / 10 : played;
    return Math.sqrt(Math.max(1, Math.min(9, racks)));
  }

  // ---------- the book ----------

  // The book's key for this player: the first one that is the same name in any case (the app's
  // findRatingKey), or - options.exact - that very key. null when they aren't in it.
  function findKey(book, name, options) {
    if (options && options.exact) return hasOwn.call(book, name) ? name : null;
    var key = keyOfName(name);
    var keys = Object.keys(book);
    for (var i = 0; i < keys.length; i++) {
      if (keyOfName(keys[i]) === key) return keys[i];
    }
    return null;
  }

  // The player's entry, made at the starting rating if they have none yet.
  function entryFor(book, name, options) {
    var key = findKey(book, name, options) || name;
    if (!book[key]) book[key] = { name: key, rating: DEFAULT_RATING, gamesPlayed: 0, history: [] };
    return book[key];
  }

  function capOf(options) {
    return options && typeof options.historyCap === "number" ? options.historyCap : HISTORY_CAP;
  }

  // One player's move from one game. fromGame tells it from a rating set by hand (setRating), so
  // taking it back (revertGame, revertSince, retract) also takes back the game it counted.
  function bump(book, name, delta, ts, options) {
    var entry = entryFor(book, name, options);
    entry.rating += delta;
    entry.gamesPlayed += 1;
    entry.history.push({ ts: ts, rating: entry.rating, delta: delta, fromGame: true });
    if (entry.history.length > capOf(options)) entry.history.shift();
    return entry;
  }

  // A game's changes into the book, in order, all stamped with the game's ts.
  function applyChanges(book, changes, ts, options) {
    return changes.map(function (c) {
      var entry = bump(book, c.name, c.delta, ts, options);
      return { name: c.name, key: entry.name, delta: c.delta, rating: entry.rating };
    });
  }

  // ---------- a game's changes ----------

  // The ratings a game is worked out from: each player's rating and games played as in the book (the
  // starting ones for someone not in it yet), plus the game's own moves so far - a name twice in one
  // game sees its first move, as when the app moved its entry in place.
  function view(book, options) {
    var moved = {};
    function idOf(name) {
      return options && options.exact ? String(name) : keyOfName(name);
    }
    function get(name) {
      var id = idOf(name);
      if (hasOwn.call(moved, id)) return moved[id];
      var key = findKey(book, name, options);
      var entry = key ? book[key] : null;
      return entry ? { rating: entry.rating, gamesPlayed: entry.gamesPlayed } : { rating: DEFAULT_RATING, gamesPlayed: 0 };
    }
    return {
      rating: function (name) {
        return get(name).rating;
      },
      games: function (name) {
        return get(name).gamesPlayed;
      },
      move: function (name, delta) {
        var now = get(name);
        moved[idOf(name)] = { rating: now.rating + delta, gamesPlayed: now.gamesPlayed + 1 };
        return { name: name, delta: delta };
      }
    };
  }

  function averageOf(v, names) {
    if (!names.length) return DEFAULT_RATING;
    var sum = names.reduce(function (total, n) {
      return total + v.rating(n);
    }, 0);
    return sum / names.length;
  }

  function averageGamesOf(v, names) {
    if (!names.length) return 0;
    return names.reduce(function (total, n) {
      return total + v.games(n);
    }, 0) / names.length;
  }

  function pairKOf(v, nameA, nameB) {
    return (kFactor(v.games(nameA)) + kFactor(v.games(nameB))) / 2;
  }

  // Both players of a game move by the same amount: each side's speed averaged.
  function pairK(book, nameA, nameB, options) {
    return pairKOf(view(book, options), nameA, nameB);
  }

  // One pairwise result: winner beat loser. Both ratings update from their pre-game values (the
  // expected score is worked out once, before either moves). weight: see gameWeight (1 = a rack).
  // (a regular against a newcomer: their share of it - moveShare - the newcomer all of it)
  function pairwise(book, winner, loser, weight, options) {
    var v = view(book, options);
    var expectedWinner = expectedScore(v.rating(winner), v.rating(loser));
    var stake = pairKOf(v, winner, loser) * (weight || 1) * (1 - expectedWinner);
    return [
      v.move(winner, Math.round(stake * moveShare(v.games(winner), v.games(loser)))),
      v.move(loser, -Math.round(stake * moveShare(v.games(loser), v.games(winner))))
    ];
  }

  // A 3+-way result (more than one name on a side, not a team game): each person on each side gets
  // exactly ONE pairwise-style update, against the strongest (highest-rated) player on the other
  // side - a real, specific opponent to be measured against. Averaging everyone together hid who
  // beat whom, and one bump per opponent let one result move someone several times over. The
  // reference ratings and every speed are read before any move.
  function multiWay(book, winners, losers, weight, options) {
    var v = view(book, options);
    function strongest(names) {
      return names.reduce(function (best, n) {
        return best === null || v.rating(n) > v.rating(best) ? n : best;
      }, null);
    }
    var strongestLoser = strongest(losers);
    var strongestWinner = strongest(winners);
    var strongestLoserRating = v.rating(strongestLoser);
    var strongestWinnerRating = v.rating(strongestWinner);
    var winnerK = winners.map(function (n) {
      return pairKOf(v, n, strongestLoser) * (weight || 1);
    });
    var loserK = losers.map(function (n) {
      return pairKOf(v, n, strongestWinner) * (weight || 1);
    });
    // (a regular's share: by the games of the one they're measured against - moveShare)
    var strongestLoserGames = v.games(strongestLoser);
    var strongestWinnerGames = v.games(strongestWinner);
    var changes = [];
    winners.forEach(function (n, i) {
      var expected = expectedScore(v.rating(n), strongestLoserRating);
      changes.push(v.move(n, Math.round(winnerK[i] * (1 - expected) * moveShare(v.games(n), strongestLoserGames))));
    });
    losers.forEach(function (n, i) {
      var expected = expectedScore(v.rating(n), strongestWinnerRating);
      changes.push(v.move(n, -Math.round(loserK[i] * expected * moveShare(v.games(n), strongestWinnerGames))));
    });
    return changes;
  }

  // A team game (Teams mode, a doubles entrant in a tournament): the team wins and loses together.
  // Each side is rated by its average, and the whole game moves at one speed (every player's own
  // speed averaged, like pairK), so each winner gains exactly what each loser gives up - whoever
  // potted the winning ball.
  function team(book, winners, losers, weight, options) {
    var v = view(book, options);
    var everyone = winners.concat(losers);
    var k = everyone.reduce(function (sum, n) {
      return sum + kFactor(v.games(n));
    }, 0) / everyone.length;
    var expectedWinner = expectedScore(averageOf(v, winners), averageOf(v, losers));
    var stake = k * (weight || 1) * (1 - expectedWinner);
    // (a regular's share: by the other side's games, averaged - moveShare)
    var winnersGames = averageGamesOf(v, winners), losersGames = averageGamesOf(v, losers);
    var changes = [];
    winners.forEach(function (n) {
      changes.push(v.move(n, Math.round(stake * moveShare(v.games(n), losersGames))));
    });
    losers.forEach(function (n) {
      changes.push(v.move(n, -Math.round(stake * moveShare(v.games(n), winnersGames))));
    });
    return changes;
  }

  // 🔁 Rotating Teams: each side by its average (the expected score from the gap between the two
  // averages), but each player at their own speed - a provisional teammate still moves faster than
  // an established one. The losers lose what the winners' side was expected to miss
  // (1 - expectedWinner), the same stake the winners win.
  function rotatingTeams(book, winners, losers, weight, options) {
    var v = view(book, options);
    var winnerAvg = averageOf(v, winners);
    var loserAvg = averageOf(v, losers);
    var expectedWinner = expectedScore(winnerAvg, loserAvg);
    var w = weight || 1;
    var winnerK = winners.map(function (n) {
      return kFactor(v.games(n)) * w;
    });
    var loserK = losers.map(function (n) {
      return kFactor(v.games(n)) * w;
    });
    var winnersGames = averageGamesOf(v, winners), losersGames = averageGamesOf(v, losers);
    var changes = [];
    winners.forEach(function (n, i) {
      changes.push(v.move(n, Math.round(winnerK[i] * (1 - expectedWinner) * moveShare(v.games(n), losersGames))));
    });
    losers.forEach(function (n, i) {
      changes.push(v.move(n, -Math.round(loserK[i] * (1 - expectedWinner) * moveShare(v.games(n), winnersGames))));
    });
    return changes;
  }

  // The way a game is rated: a team game the team way (Rotating Teams' own speeds, or shared), more
  // than one name on a side the multi-way, else one on one. A side with nobody on it: not rated.
  function gameChanges(book, game, options) {
    var winners = game.winners || [];
    var losers = game.losers || [];
    if (!winners.length || !losers.length) return [];
    if (game.team) return game.rotating ? rotatingTeams(book, winners, losers, game.weight, options) : team(book, winners, losers, game.weight, options);
    if (winners.length > 1 || losers.length > 1) return multiWay(book, winners, losers, game.weight, options);
    return pairwise(book, winners[0], losers[0], game.weight, options);
  }

  // A game rated into the book. Returns its applied changes ([] when it can't be rated).
  function rateGame(book, game, options) {
    return applyChanges(book, gameChanges(book, game, options), game.ts, options);
  }

  // ---------- by hand, and taken back ----------

  // A rating set by hand, not a game result: its own history point (the graph shows it), not a
  // game played.
  function setRating(book, name, rating, ts, options) {
    var entry = entryFor(book, name, options);
    var delta = rating - entry.rating;
    entry.rating = rating;
    entry.history.push({ ts: ts, rating: rating, delta: delta });
    if (entry.history.length > capOf(options)) entry.history.shift();
    return entry;
  }

  // The last game taken back (undo): every point stamped with its ts at the end of these players'
  // histories popped - the exact inverse of bump (a free-for-all can stamp a player more than once).
  // Returns whether anything changed.
  function revertGame(book, names, ts, options) {
    var seen = {};
    var changed = false;
    names.forEach(function (name) {
      if (seen[name]) return;
      seen[name] = true;
      var key = findKey(book, name, options);
      if (!key) return;
      var entry = book[key];
      var history = entry.history || [];
      while (history.length && history[history.length - 1].ts === ts) {
        var popped = history.pop();
        entry.rating -= popped.delta;
        if (popped.fromGame) entry.gamesPlayed = Math.max(0, entry.gamesPlayed - 1);
        changed = true;
      }
    });
    return changed;
  }

  // Every change (a game's or one set by hand) at or after this instant (ms) undone, for everyone -
  // a day restarted from scratch restarts its rating movement too. Returns key -> the points taken
  // out (newest first), for a recovery copy.
  function revertSince(book, startMs) {
    var popped = {};
    Object.keys(book).forEach(function (key) {
      var entry = book[key];
      var history = entry.history || [];
      while (history.length) {
        var last = history[history.length - 1];
        var t = last.ts ? new Date(last.ts).getTime() : NaN;
        if (isNaN(t) || t < startMs) break;
        history.pop();
        entry.rating -= last.delta;
        if (last.fromGame) entry.gamesPlayed = Math.max(0, entry.gamesPlayed - 1);
        if (!popped[key]) popped[key] = [];
        popped[key].push(last);
      }
    });
    return popped;
  }

  // One game's change taken out wherever it is (a game deleted, a rack undone, a match cancelled):
  // exact when it's still each player's latest point; if other games came after, that point is
  // removed and the later points move by the same amount (the close way, short of rebuilding every
  // rating). Returns key -> the points removed.
  function retract(book, ts) {
    var removed = {};
    Object.keys(book).forEach(function (key) {
      var entry = book[key];
      var history = entry.history || [];
      for (var i = history.length - 1; i >= 0; i--) {
        if (history[i].ts !== ts) continue;
        var h = history.splice(i, 1)[0];
        entry.rating -= h.delta;
        if (h.fromGame) entry.gamesPlayed = Math.max(0, entry.gamesPlayed - 1);
        for (var j = i; j < history.length; j++) history[j].rating -= h.delta;
        (removed[key] = removed[key] || []).push(h);
      }
    });
    return removed;
  }

  // ---------- case variants ----------

  // "bob" and "Bob" in one book merged into one player: histories deduped by time, the rating from
  // the merged, time-sorted history, the name capitalised - an old lowercase import never leaves a
  // player with two rating tracks. Games played: each variant's own count summed (a history keeps
  // only its last points, and a rating set by hand is a point that isn't a game - its length would
  // undercount an established player back to the provisional speed). Returns { ratings, changed }.
  function consolidateCaseVariants(ratings) {
    var groups = {};
    Object.keys(ratings).forEach(function (name) {
      var key = keyOfName(name);
      if (!groups[key]) groups[key] = [];
      groups[key].push(name);
    });
    var changed = false;
    var result = {};
    Object.keys(groups).forEach(function (key) {
      var names = groups[key];
      if (names.length === 1) {
        var soloName = capitalized(names[0]);
        if (soloName !== names[0]) {
          changed = true;
          var solo = ratings[names[0]];
          result[soloName] = { name: soloName, rating: solo.rating, gamesPlayed: solo.gamesPlayed, history: solo.history };
        } else {
          result[soloName] = ratings[names[0]];
        }
        return;
      }
      changed = true;
      var seen = {};
      var mergedHistory = [];
      var gamesPlayed = names.reduce(function (sum, n) {
        return sum + (ratings[n].gamesPlayed || 0);
      }, 0);
      names.forEach(function (n) {
        (ratings[n].history || []).forEach(function (h) {
          if (seen[h.ts]) return;
          seen[h.ts] = true;
          mergedHistory.push(h);
        });
      });
      mergedHistory.sort(function (a, b) {
        return a.ts.localeCompare(b.ts);
      });
      var canonical = capitalized(names[0]);
      result[canonical] = {
        name: canonical,
        rating: mergedHistory.length ? mergedHistory[mergedHistory.length - 1].rating : DEFAULT_RATING,
        gamesPlayed: gamesPlayed,
        history: mergedHistory
      };
    });
    return { ratings: result, changed: changed };
  }

  // ---------- every rating from the games ----------

  // Games (and ratings set by hand) in time order - a rating set by hand after a game at the same
  // instant.
  function byTime(a, b) {
    return a.ts.localeCompare(b.ts) || (a.manual ? 1 : 0) - (b.manual ? 1 : 0);
  }

  // Every rating rebuilt from nothing by replaying the games in time order - the only way to have
  // games played, speeds and ratings all agree with what happened (Elo is relational: a win's move
  // depends on the opponent's rating at the time, so everyone is replayed together). What the
  // server keeps (one rating everywhere, from every game in every Club), and js/app.js's
  // recomputeAllRatingsFromGameHistory.
  // events: games and ratings set by hand (see the top), in any order; one without a ts is left out.
  //   A rating set by hand stays as an event at its own moment (reset: games played start over).
  // options: { exact, historyCap, ratings (a book to start from instead of nothing - not changed) }
  // -> { ratings: the book, rated: { ts: true } for every game rated,
  //      games: [{ ts, changes: [applied change] }] - each rated game's moves, in order }
  function replay(events, options) {
    var book = options && options.ratings ? JSON.parse(JSON.stringify(options.ratings)) : {};
    var rated = {};
    var games = [];
    var cap = capOf(options);
    (events || [])
      .filter(function (e) {
        return e && typeof e.ts === "string" && e.ts;
      })
      .sort(byTime)
      .forEach(function (e) {
        if (e.manual) {
          var entry = entryFor(book, e.name, options);
          entry.history.push({ ts: e.ts, rating: e.rating, delta: e.rating - entry.rating, reset: e.reset || undefined });
          if (entry.history.length > cap) entry.history.shift();
          entry.rating = e.rating;
          if (e.reset) entry.gamesPlayed = 0;
          return;
        }
        var applied = rateGame(book, e, options);
        if (!applied.length) return;
        rated[e.ts] = true;
        games.push({ ts: e.ts, changes: applied });
      });
    return { ratings: book, rated: rated, games: games };
  }

  var api = {
    DEFAULT_RATING: DEFAULT_RATING,
    PROVISIONAL_GAMES: PROVISIONAL_GAMES,
    K_PROVISIONAL: K_PROVISIONAL,
    K_ESTABLISHED: K_ESTABLISHED,
    HISTORY_CAP: HISTORY_CAP,
    nameKey: keyOfName,
    capitalizeName: capitalized,
    expectedScore: expectedScore,
    kFactor: kFactor,
    moveShare: moveShare,
    rules: rules,
    gameWeight: gameWeight,
    leagueMatchWeight: leagueMatchWeight,
    findKey: findKey,
    entryFor: entryFor,
    bump: bump,
    applyChanges: applyChanges,
    pairK: pairK,
    pairwise: pairwise,
    multiWay: multiWay,
    team: team,
    rotatingTeams: rotatingTeams,
    gameChanges: gameChanges,
    rateGame: rateGame,
    setRating: setRating,
    revertGame: revertGame,
    revertSince: revertSince,
    retract: retract,
    consolidateCaseVariants: consolidateCaseVariants,
    replay: replay
  };
  // (a module - Node, the server's bundle: exported, no global; a page: PMCLib.rating)
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else {
    root.PMCLib = root.PMCLib || {};
    root.PMCLib.rating = api;
  }
})(typeof window !== "undefined" ? window : typeof self !== "undefined" ? self : this);
