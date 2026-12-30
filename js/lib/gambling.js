// js/lib/gambling.js
// 💰 Gambling (2026-12-29, the owner: "when I play with some people, we count how many balls are left on the table to
// account of money own ... we also count a win for one point ... a separate section called gambling"): what each game
// between the players marked 💰 costs, who owes whom, what's been paid, the history, and a fuzzy search on the names.
// Pure: no page, no storage - js/app.js has it as PMCLib.gambling, the unit tests as a module.
//
// The rules (the owner's choices, 2026-12-29):
// - a game counts only between players marked 💰 (settings.players) - every one of their games, from the first, unless
//   a day is picked to count from (settings.from, a pool day "YYYY-MM-DD"; the owner, the day it went live: "there
//   should be a long history of ball left in the table") - and not once it's left out by hand (settings.excluded: its ts);
// - its price: the win's, for its game type (settings.winPrices[type]; else 5 for 9-ball and 10-ball, 1 for the rest -
//   "we also count a win for one point"), plus - "count balls left hanging" on - the balls left × settings.ballPrice
//   (1), except where balls left aren't asked (9-ball, 10-ball, snooker: NO_BALLS);
// - a team game, or one with more than one beaten: each marked player on the losing side owes the price, split evenly
//   among the marked winners;
// - a payment { id, ts, from, to, amount } takes that much off what `from` owes `to`.
//
// The functions:
//   normalize(s)               the settings, every field there and sane (from "": every game)
//   winPrice(type, s)          what a win at this game type costs
//   ballsCounted(type, s)      are this game type's balls left counted?
//   gamePrice(game, s)         { win, balls, ballsAmount, total } - what each losing player owes for this game
//   ledger(racks, s, o)        { entries, players } - every game between marked players (left-out ones too) and every
//                              payment, in time order; a game's moves [{ from, to, amount }] (none when left out).
//                              racks: [{ ts, g, winners, losers }] (js/lib/night-timeline.js racks); o.dayOf(ts)
//   owed(entries, a, b)        what a owes b, net (negative: b owes a); b null: what a owes everyone, net
//   balances(entries)          [{ from, to, amount, wins, balls }] - each pair's net debt, the largest first
//   history(entries, a, b)     [{ entry, delta, balance }] - the entries between a and b (b null: all of a's), each
//                              with what it moved (+: a owes more) and what a owed after it
//   fuzzy(query, names, key)   the names that match, best first: the whole name, a word's start, inside, the letters
//                              in order ("bbs" → "Bob Smith"); key: how a name is folded (nearKey: accents, spaces...)
//   money(x)                   x to the cent
(function (root) {
  "use strict";

  var NO_BALLS = ["9ball", "10ball", "snooker"];
  var DEFAULT_WIN_PRICES = { "9ball": 5, "10ball": 5 };

  function money(x) {
    var n = Number(x);
    return isFinite(n) ? Math.round(n * 100) / 100 : 0;
  }
  function price(x, dflt) {
    var n = typeof x === "string" ? parseFloat(x.replace(",", ".")) : Number(x);
    return isFinite(n) && n >= 0 && n < 1e6 ? money(n) : dflt;
  }
  function names(list) {
    var seen = {}, out = [];
    (Array.isArray(list) ? list : []).forEach(function (n) {
      if (typeof n === "string" && n.trim() && !seen[n]) { seen[n] = true; out.push(n); }
    });
    return out;
  }
  function isDay(d) { return typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d); }

  function normalize(s) {
    s = s && typeof s === "object" ? s : {};
    var winPrices = {};
    Object.keys(s.winPrices && typeof s.winPrices === "object" ? s.winPrices : {}).forEach(function (t) {
      var p = price(s.winPrices[t], null);
      if (p !== null) winPrices[t] = p;
    });
    var payments = (Array.isArray(s.payments) ? s.payments : []).filter(function (p) {
      return p && typeof p.id === "string" && typeof p.ts === "string" && typeof p.from === "string" && typeof p.to === "string" && p.from !== p.to && price(p.amount, 0) > 0;
    }).map(function (p) { return { id: p.id, ts: p.ts, from: p.from, to: p.to, amount: price(p.amount, 0), all: !!p.all }; });
    return {
      countBalls: s.countBalls !== false,
      ballPrice: price(s.ballPrice, 1),
      winPrices: winPrices,
      currency: typeof s.currency === "string" && s.currency.trim() ? s.currency.trim().slice(0, 3) : "$",
      from: isDay(s.from) ? s.from : "",
      players: names(s.players),
      excluded: names(s.excluded),
      payments: payments
    };
  }

  function winPrice(type, s) {
    if (s && s.winPrices && typeof s.winPrices[type] === "number") return s.winPrices[type];
    return DEFAULT_WIN_PRICES[type] !== undefined ? DEFAULT_WIN_PRICES[type] : 1;
  }
  function ballsCounted(type, s) {
    return !!(s && s.countBalls) && NO_BALLS.indexOf(type) === -1;
  }
  function ballsOf(g) {
    var n = g && g.ballsLeftOnTable;
    return typeof n === "number" && isFinite(n) && n > 0 ? Math.min(15, Math.round(n)) : 0;
  }
  function gamePrice(g, s) {
    var type = (g && g.gameType) || "";
    var win = winPrice(type, s);
    var balls = ballsCounted(type, s) ? ballsOf(g) : 0;
    var ballsAmount = money(balls * ((s && s.ballPrice) || 0));
    return { win: win, balls: balls, ballsAmount: ballsAmount, total: money(win + ballsAmount) };
  }

  // (the 5 a.m. pool day of a time, as js/lib/pool-day.js has it - when the page doesn't pass its own)
  function poolDay(ts) {
    var d = new Date(ts);
    if (d.getHours() < 5) d.setDate(d.getDate() - 1);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function ledger(racks, s, o) {
    o = o || {};
    var dayOf = o.dayOf || poolDay;
    var marked = {};
    s.players.forEach(function (n) { marked[n] = true; });
    var excluded = {};
    s.excluded.forEach(function (ts) { excluded[ts] = true; });
    var entries = [];
    (racks || []).forEach(function (r) {
      if (!r || !r.ts || !r.g) return;
      var winners = names(r.winners).filter(function (n) { return marked[n]; });
      var losers = names(r.losers).filter(function (n) { return marked[n] && winners.indexOf(n) === -1; });
      if (!winners.length || !losers.length) return;
      var day = dayOf(r.ts);
      if (s.from && day < s.from) return;
      var p = gamePrice(r.g, s), out = !!excluded[r.ts], moves = [];
      if (!out) losers.forEach(function (l) {
        winners.forEach(function (w) { moves.push({ from: l, to: w, amount: money(p.total / winners.length) }); });
      });
      entries.push({ kind: "game", ts: r.ts, day: day, gameType: r.g.gameType || "", gameLabel: r.g.gameLabel || "", winners: winners, losers: losers,
        ballsLeft: typeof r.g.ballsLeftOnTable === "number" ? r.g.ballsLeftOnTable : null, ballsCounted: ballsCounted(r.g.gameType || "", s),
        price: p, excluded: out, moves: moves });
    });
    s.payments.forEach(function (p) {
      entries.push({ kind: "payment", ts: p.ts, day: dayOf(p.ts), id: p.id, from: p.from, to: p.to, amount: p.amount, all: p.all,
        moves: [{ from: p.to, to: p.from, amount: p.amount }] });
    });
    entries.sort(function (a, b) { return a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0; });
    var players = {};
    entries.forEach(function (e) { e.moves.forEach(function (m) { players[m.from] = players[m.to] = true; }); });
    return { entries: entries, players: Object.keys(players).sort() };
  }

  // (what an entry moves onto a's side against b - +: a owes more; b null: against everyone)
  function deltaOf(e, a, b) {
    var d = 0;
    e.moves.forEach(function (m) {
      if (m.from === a && (b === null || m.to === b)) d += m.amount;
      else if (m.to === a && (b === null || m.from === b)) d -= m.amount;
    });
    return money(d);
  }
  function involves(e, a, b) {
    if (e.kind === "payment") return (e.from === a && (b === null || e.to === b)) || (e.to === a && (b === null || e.from === b));
    var sides = [e.winners, e.losers];
    var aIn = sides.some(function (x) { return x.indexOf(a) !== -1; });
    if (!aIn) return false;
    if (b === null) return true;
    return (e.winners.indexOf(a) !== -1 && e.losers.indexOf(b) !== -1) || (e.losers.indexOf(a) !== -1 && e.winners.indexOf(b) !== -1);
  }
  function owed(entries, a, b) {
    var total = 0;
    (entries || []).forEach(function (e) { total += deltaOf(e, a, b === undefined ? null : b); });
    return money(total);
  }
  function balances(entries) {
    var pairs = {};
    (entries || []).forEach(function (e) {
      e.moves.forEach(function (m) {
        var lo = m.from < m.to ? m.from : m.to, hi = lo === m.from ? m.to : m.from;
        var k = lo + "\n" + hi;
        var p = pairs[k] || (pairs[k] = { lo: lo, hi: hi, net: 0, wins: {}, balls: {} });
        p.net += m.from === lo ? m.amount : -m.amount; // (+: lo owes hi)
        if (e.kind === "game") {
          p.wins[m.to] = (p.wins[m.to] || 0) + 1;
          p.balls[m.to] = (p.balls[m.to] || 0) + (e.price.balls || 0);
        }
      });
    });
    return Object.keys(pairs).map(function (k) {
      var p = pairs[k], net = money(p.net);
      if (!net) return null;
      var from = net > 0 ? p.lo : p.hi, to = net > 0 ? p.hi : p.lo;
      return { from: from, to: to, amount: Math.abs(net), wins: p.wins[to] || 0, balls: p.balls[to] || 0, lost: p.wins[from] || 0 };
    }).filter(Boolean).sort(function (x, y) { return y.amount - x.amount || x.from.localeCompare(y.from) || x.to.localeCompare(y.to); });
  }
  function history(entries, a, b) {
    b = b === undefined ? null : b;
    var balance = 0;
    return (entries || []).filter(function (e) { return involves(e, a, b); }).map(function (e) {
      var delta = deltaOf(e, a, b);
      balance = money(balance + delta);
      return { entry: e, delta: delta, balance: balance };
    });
  }

  // 🔎 names matching what's typed, best first (a name folded by key: accents, case, spaces - nearKey on the page)
  function fuzzy(query, list, key) {
    key = key || function (n) { return String(n || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[\s'’.-]+/g, ""); };
    var words = function (n) { return String(n || "").split(/[\s'’.-]+/).filter(Boolean).map(key); };
    var q = key(query);
    if (!q) return names(list);
    var scored = [];
    names(list).forEach(function (n, i) {
      var k = key(n), score = -1;
      if (k === q) score = 0;
      else if (k.indexOf(q) === 0) score = 1;
      else if (words(n).some(function (w) { return w.indexOf(q) === 0; })) score = 2;
      else if (k.indexOf(q) !== -1) score = 3;
      else {
        // (the letters in order, the tighter the better)
        var at = 0, gaps = 0, last = -1;
        for (var j = 0; j < q.length && at !== -1; j++) {
          at = k.indexOf(q[j], last + 1);
          if (at === -1) break;
          if (last !== -1) gaps += at - last - 1;
          last = at;
        }
        if (at !== -1 && j === q.length) score = 4 + gaps / 100;
      }
      if (score >= 0) scored.push({ n: n, score: score, i: i });
    });
    return scored.sort(function (x, y) { return x.score - y.score || x.i - y.i; }).map(function (x) { return x.n; });
  }

  var api = { normalize: normalize, winPrice: winPrice, ballsCounted: ballsCounted, gamePrice: gamePrice, ledger: ledger, owed: owed,
    balances: balances, history: history, fuzzy: fuzzy, money: money, NO_BALLS: NO_BALLS, DEFAULT_WIN_PRICES: DEFAULT_WIN_PRICES };
  root.PMCLib = root.PMCLib || {};
  root.PMCLib.gambling = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
