// js/lib/league.js
// League standings as the sum of the match list, seasons and teams, and merging two copies of a 
// league (another device's) into one.
// Pure: no page, no storage, no app state - js/app.js calls it through
// PMCLib.league (loaded before it), and the unit tests (tests/unit/) load it in Node.
// Moved out of js/app.js as it was (P29).
(function (root) {
  "use strict";

  // ---- League standings from the match list (P23) ----
  // A member's played / won / points are the sum of the league's matches,
  // so an edit, a delete, a merged import or the relay just recomputes.
  // A league saved before every match was kept may count more than its
  // list: that difference is taken once as a baseline (season 1) and
  // kept, so nobody loses what they had.
  function leagueMatchSums(league, season, week) {
    var sums = {};
    (league.members || []).forEach(function (mem) { sums[mem.name] = { played: 0, won: 0, points: 0 }; });
    (league.matches || []).forEach(function (m) {
      if (season && (m.season || 1) !== season) return;
      if (week && (m.week || 1) !== week) return;
      [["playerA", "leaguePointsA"], ["playerB", "leaguePointsB"]].forEach(function (side) {
        var s = sums[m[side[0]]];
        if (!s) return;
        s.played += 1;
        if (m.winner === m[side[0]]) s.won += 1;
        s.points += m[side[1]] || 0;
      });
    });
    return sums;
  }

  function takeLeagueStandingsBaseline(league) {
    var sums = leagueMatchSums(league);
    var base = {};
    (league.members || []).forEach(function (mem) {
      var s = sums[mem.name];
      var extra = { played: Math.max(0, (mem.matchesPlayed || 0) - s.played), won: Math.max(0, (mem.matchesWon || 0) - s.won), points: Math.max(0, (mem.leaguePoints || 0) - s.points) };
      if (extra.played || extra.won || extra.points) base[mem.name] = extra;
    });
    league.standingsBaseline = base;
    league.standingsFromMatches = true;
  }

  function recomputeLeagueStandings(league) {
    var sums = leagueMatchSums(league);
    var base = league.standingsBaseline || {};
    (league.members || []).forEach(function (mem) {
      var s = sums[mem.name], b = base[mem.name] || {};
      mem.matchesPlayed = (b.played || 0) + s.played;
      mem.matchesWon = (b.won || 0) + s.won;
      mem.leaguePoints = (b.points || 0) + s.points;
    });
  }

  // One season's (or one week's) standings rows (members with those counts only)
  function leagueSeasonRows(league, season, week) {
    var sums = leagueMatchSums(league, season, week);
    var base = season === 1 && !week ? league.standingsBaseline || {} : {};
    return (league.members || []).map(function (mem) {
      var s = sums[mem.name], b = base[mem.name] || {};
      return Object.assign({}, mem, { matchesPlayed: (b.played || 0) + s.played, matchesWon: (b.won || 0) + s.won, leaguePoints: (b.points || 0) + s.points });
    });
  }

  // Teams' standings: their members' totals (the rows given)
  function leagueTeamRows(league, rows) {
    return (league.teams || []).map(function (team) {
      var mine = rows.filter(function (r) { var t = leagueTeamForMember(league, r.name); return t && t.id === team.id; });
      return {
        name: team.name,
        played: mine.reduce(function (a, r) { return a + r.matchesPlayed; }, 0),
        won: mine.reduce(function (a, r) { return a + r.matchesWon; }, 0),
        points: mine.reduce(function (a, r) { return a + r.leaguePoints; }, 0)
      };
    }).sort(function (a, b) { return b.points - a.points || b.won - a.won || a.name.localeCompare(b.name); });
  }

  // ---- Team matches (a team night on one table: Team A v Team B) ----
  // league.teamMatches: { id, season, week, table, teamA, teamB, planned,
  // startedAt, endedAt }. Each individual match played for it carries its
  // teamMatchId; the team's score is the individual matches its players won.
  function teamMatchSide(league, tm, name) {
    var t = leagueTeamForMember(league, name);
    if (!t) return null;
    if (t.id === tm.teamA) return "a";
    if (t.id === tm.teamB) return "b";
    return null;
  }

  // { winsA, winsB, racksA, racksB, played, planned, done, winner } -
  // winner: tm.teamA / tm.teamB, "tie", or null while it's still going
  function teamMatchResult(league, tm) {
    var r = { winsA: 0, winsB: 0, racksA: 0, racksB: 0, played: 0, planned: tm.planned || 0, done: !!tm.endedAt, winner: null };
    (league.matches || []).forEach(function (m) {
      if (m.teamMatchId !== tm.id) return;
      r.played += 1;
      var winSide = teamMatchSide(league, tm, m.winner);
      if (winSide === "a") r.winsA += 1;
      else if (winSide === "b") r.winsB += 1;
      [["playerA", "scoreA"], ["playerB", "scoreB"]].forEach(function (k) {
        var side = teamMatchSide(league, tm, m[k[0]]);
        if (side === "a") r.racksA += m[k[1]] || 0;
        else if (side === "b") r.racksB += m[k[1]] || 0;
      });
    });
    if (r.done) r.winner = r.winsA > r.winsB ? tm.teamA : r.winsB > r.winsA ? tm.teamB : "tie";
    return r;
  }

  // Teams' standings for a season (and week), from the matches: team
  // matches (nights) won, lost and tied, individual matches won and lost,
  // racks for and against, and league points. Ranked by team matches won
  // (a tie half a win), then individual matches won, then points, then
  // the rack difference. A team match counts once it's over.
  function leagueTeamStandings(league, season, week) {
    var inPeriod = function (x) {
      return (!season || (x.season || 1) === season) && (!week || (x.week || 1) === week);
    };
    var rows = {};
    (league.teams || []).forEach(function (team) {
      rows[team.id] = { id: team.id, name: team.name, nightsWon: 0, nightsLost: 0, nightsTied: 0, matchesWon: 0, matchesLost: 0, racksFor: 0, racksAgainst: 0, points: 0 };
    });
    (league.matches || []).forEach(function (m) {
      if (!inPeriod(m)) return;
      [["playerA", "scoreA", "leaguePointsA", "scoreB"], ["playerB", "scoreB", "leaguePointsB", "scoreA"]].forEach(function (k) {
        var t = leagueTeamForMember(league, m[k[0]]);
        var row = t && rows[t.id];
        if (!row) return;
        if (m.winner === m[k[0]]) row.matchesWon += 1;
        else row.matchesLost += 1;
        row.racksFor += m[k[1]] || 0;
        row.racksAgainst += m[k[3]] || 0;
        row.points += m[k[2]] || 0;
      });
    });
    (league.teamMatches || []).forEach(function (tm) {
      if (!tm.endedAt || !inPeriod(tm)) return;
      var r = teamMatchResult(league, tm);
      if (!r.played) return;
      var a = rows[tm.teamA], b = rows[tm.teamB];
      if (r.winner === "tie") { if (a) a.nightsTied += 1; if (b) b.nightsTied += 1; }
      else if (r.winner === tm.teamA) { if (a) a.nightsWon += 1; if (b) b.nightsLost += 1; }
      else { if (b) b.nightsWon += 1; if (a) a.nightsLost += 1; }
    });
    return Object.keys(rows).map(function (id) { return rows[id]; }).sort(function (a, b) {
      return (b.nightsWon * 2 + b.nightsTied) - (a.nightsWon * 2 + a.nightsTied) ||
        b.matchesWon - a.matchesWon || b.points - a.points ||
        (b.racksFor - b.racksAgainst) - (a.racksFor - a.racksAgainst) || a.name.localeCompare(b.name);
    });
  }

  // 📅 A season's schedule: every team plays every other team once per round
  // (rounds 2: home and away), one meeting a week - the circle method, the
  // first team fixed and the others turning. An odd number of teams gets a
  // bye each week (null). Returns weeks: [[[a, b], ...], ...] - b null for a bye.
  function roundRobinSchedule(teamIds, rounds) {
    var list = (teamIds || []).slice();
    if (list.length < 2) return [];
    if (list.length % 2) list.push(null);
    var n = list.length, weeks = [];
    for (var r = 0; r < n - 1; r++) {
      var week = [];
      for (var i = 0; i < n / 2; i++) {
        var a = list[i], b = list[n - 1 - i];
        // (the fixed team alternates home and away)
        if (i === 0 && r % 2 === 1) { var t = a; a = b; b = t; }
        if (a === null) { a = b; b = null; }
        week.push([a, b]);
      }
      // byes last in the week
      week.sort(function (x, y) { return (x[1] === null) - (y[1] === null); });
      weeks.push(week);
      list.splice(1, 0, list.pop());
    }
    var all = weeks.slice();
    for (var k = 1; k < (rounds || 1); k++) {
      weeks.forEach(function (w) {
        all.push(w.map(function (p) { return p[1] === null ? [p[0], null] : (k % 2 ? [p[1], p[0]] : [p[0], p[1]]); }));
      });
    }
    return all;
  }

  // A season's weeks that have a match or a team match, in order
  function leagueWeeksPlayed(league, season) {
    var weeks = {};
    (league.matches || []).concat(league.teamMatches || []).forEach(function (x) {
      if ((x.season || 1) === season) weeks[x.week || 1] = true;
    });
    return Object.keys(weeks).map(Number).sort(function (a, b) { return a - b; });
  }

  // Merges a league file into this device's copy of the same league (P23):
  // matches by id (an id on both: the later edit wins), deleted matches
  // stay deleted (either side's), members, teams and the latest
  // season/week added; then the standings recomputed. Returns the matches
  // this device didn't have (for their rating changes).
  function mergeLeagueInto(local, incoming) {
    var deleted = {};
    (local.deletedMatchIds || []).concat(incoming.deletedMatchIds || []).forEach(function (id) { deleted[id] = true; });
    var byId = {};
    var added = [];
    (local.matches || []).forEach(function (m) { byId[m.id] = m; });
    (incoming.matches || []).forEach(function (m) {
      var mine = byId[m.id];
      if (!mine) {
        byId[m.id] = m;
        if (!deleted[m.id]) added.push(m);
      } else if ((m.editedAt || m.ts || "") > (mine.editedAt || mine.ts || "")) {
        byId[m.id] = m;
      }
    });
    local.matches = Object.keys(byId).map(function (id) { return byId[id]; }).filter(function (m) { return !deleted[m.id]; }).sort(function (a, b) { return (a.ts || "").localeCompare(b.ts || ""); });
    local.deletedMatchIds = Object.keys(deleted);
    (incoming.members || []).forEach(function (mem) {
      if (!local.members.some(function (x) { return x.name === mem.name; })) local.members.push(Object.assign({}, mem, { matchesPlayed: 0, matchesWon: 0, leaguePoints: 0 }));
    });
    (incoming.teams || []).forEach(function (team) {
      if (!(local.teams || []).some(function (x) { return x.id === team.id; })) (local.teams = local.teams || []).push(team);
    });
    // team matches by id (an ended copy wins over one still going)
    var tmById = {};
    (local.teamMatches || []).forEach(function (tm) { tmById[tm.id] = tm; });
    (incoming.teamMatches || []).forEach(function (tm) {
      var mine = tmById[tm.id];
      if (!mine || (tm.endedAt && !mine.endedAt)) tmById[tm.id] = tm;
    });
    local.teamMatches = Object.keys(tmById).map(function (id) { return tmById[id]; }).sort(function (a, b) { return (a.startedAt || "").localeCompare(b.startedAt || ""); });
    var base = local.standingsBaseline || {};
    Object.keys(incoming.standingsBaseline || {}).forEach(function (n) { if (!base[n]) base[n] = incoming.standingsBaseline[n]; });
    local.standingsBaseline = base;
    if ((incoming.season || 1) > (local.season || 1) || ((incoming.season || 1) === (local.season || 1) && (incoming.week || 1) > (local.week || 1))) {
      local.season = incoming.season || 1;
      local.week = incoming.week || 1;
    }
    recomputeLeagueStandings(local);
    return added;
  }

  // A member belongs to at most one team per league - "assign a team to a
  // table" seeds that table's queue with the whole roster, so a name on
  // two teams at once would make that seed ambiguous. Returns the team
  // they're already on, or null.
  function leagueTeamForMember(league, name) {
    var match = (league.teams || []).filter(function (t) {
      return t.memberNames.indexOf(name) !== -1;
    });
    return match.length ? match[0] : null;
  }

  var api = {
    leagueMatchSums: leagueMatchSums,
    takeLeagueStandingsBaseline: takeLeagueStandingsBaseline,
    recomputeLeagueStandings: recomputeLeagueStandings,
    leagueSeasonRows: leagueSeasonRows,
    leagueTeamRows: leagueTeamRows,
    leagueTeamForMember: leagueTeamForMember,
    teamMatchResult: teamMatchResult,
    leagueTeamStandings: leagueTeamStandings,
    leagueWeeksPlayed: leagueWeeksPlayed,
    roundRobinSchedule: roundRobinSchedule,
    mergeLeagueInto: mergeLeagueInto
  };
  root.PMCLib = root.PMCLib || {};
  root.PMCLib.league = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
