// js/lib/club-places.js
// 📍 The Club of the place (2026-12-16, the owner: "I would like you to use the location. So when I am using a club at
// a certain place and I go back to that place, it should go by default to that club. It should ask me though, if I
// want to switch club, if I'm in another club ... you're at Georgian Vault, would you like to switch for the Georgian
// Vault club?").
// - A place is remembered for a Club where a game is scored for it (or where its manager says "I play for it here"):
//   { id (the Club's), name, lat, lon, at }. The same spot again (within SAME_SPOT_M) only renews it; a Club keeps its
//   PER_CLUB latest spots, the device MAX_PLACES in all.
// - Back near one (NEAR_M, plus what the position's own accuracy allows - a position too vague says nothing): that
//   Club is offered when it's one of mine, isn't the one played for now, and wasn't turned down in the last
//   ASK_AGAIN_MS. Two Clubs at the same spot: the one played for there last.
// Pure: no page, no storage, no location asked - js/app.js does those (the places stay on the device) and calls this
// through PMCLib.clubPlaces; the unit tests run it in Node.
(function (root) {
  "use strict";

  var NEAR_M = 200, SAME_SPOT_M = 150, VAGUE_M = 1500, PER_CLUB = 4, MAX_PLACES = 40, ASK_AGAIN_MS = 6 * 3600 * 1000;

  function num(v) { return typeof v === "number" && isFinite(v); }
  function okPlace(p) {
    return !!p && typeof p === "object" && typeof p.id === "string" && p.id !== "" && num(p.lat) && num(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
  }
  // metres between two points (haversine)
  function distance(a, b) {
    var rad = Math.PI / 180, R = 6371000;
    var dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }
  function clean(places) {
    return (Array.isArray(places) ? places : []).filter(okPlace).map(function (p) {
      return { id: p.id, name: typeof p.name === "string" ? p.name.slice(0, 120) : "", lat: p.lat, lon: p.lon, at: num(p.at) ? p.at : 0 };
    });
  }

  // places with this one remembered → a new list
  function remember(places, place) {
    var list = clean(places);
    if (!okPlace(place)) return list;
    var fresh = { id: place.id, name: typeof place.name === "string" ? place.name.slice(0, 120) : "", lat: place.lat, lon: place.lon, at: num(place.at) ? place.at : 0 };
    var same = -1;
    list.forEach(function (p, i) { if (p.id === fresh.id && distance(p, fresh) <= SAME_SPOT_M && (same === -1 || p.at > list[same].at)) same = i; });
    if (same !== -1) list.splice(same, 1);
    // (the Club's name as it is now, on all its places)
    if (fresh.name) list.forEach(function (p) { if (p.id === fresh.id) p.name = fresh.name; });
    list.push(fresh);
    var mine = list.filter(function (p) { return p.id === fresh.id; }).sort(function (a, b) { return b.at - a.at; });
    mine.slice(PER_CLUB).forEach(function (old) { list.splice(list.indexOf(old), 1); });
    list.sort(function (a, b) { return b.at - a.at; });
    return list.slice(0, MAX_PLACES);
  }
  function forget(places, id) {
    return clean(places).filter(function (p) { return p.id !== id; });
  }

  // here: { lat, lon, accuracy (m) } → the remembered place this is, or null
  function near(places, here) {
    if (!here || !num(here.lat) || !num(here.lon)) return null;
    var acc = num(here.accuracy) && here.accuracy > 0 ? here.accuracy : 0;
    if (acc > VAGUE_M) return null;
    var reach = NEAR_M + Math.min(acc, 300);
    var hits = clean(places).map(function (p) { return { place: p, d: distance(p, here) }; }).filter(function (h) { return h.d <= reach; });
    if (!hits.length) return null;
    hits.sort(function (a, b) { return b.place.at - a.place.at || a.d - b.d; });
    return { id: hits[0].place.id, name: hits[0].place.name, distance: Math.round(hits[0].d) };
  }

  // what to do, back somewhere: opts { places, here, currentId ("" - no Club), myClubs: [{ id, name }], declined: { id: ms },
  // now (ms) } → { ask: false } | { ask: true, id, name, from: "club" | "none" }
  function decide(opts) {
    opts = opts || {};
    var spot = near(opts.places, opts.here);
    if (!spot) return { ask: false, near: null };
    var mine = (Array.isArray(opts.myClubs) ? opts.myClubs : []).filter(function (c) { return c && c.id === spot.id; })[0];
    if (!mine) return { ask: false, near: spot.id };
    var current = typeof opts.currentId === "string" ? opts.currentId : "";
    if (current === spot.id) return { ask: false, near: spot.id };
    var said = opts.declined && Object.prototype.hasOwnProperty.call(opts.declined, spot.id) ? opts.declined[spot.id] : 0;
    if (num(said) && num(opts.now) && opts.now - said < ASK_AGAIN_MS && opts.now >= said) return { ask: false, near: spot.id };
    return { ask: true, near: spot.id, id: spot.id, name: typeof mine.name === "string" && mine.name ? mine.name : spot.name, from: current ? "club" : "none" };
  }

  // 🌙 Gone from where the night is played (2026-12-17, the owner: "When my location changes, about 1 mile, close the
  // evening and the games"): night - where its last game was scored, { lat, lon } - against here, { lat, lon, accuracy }.
  // Gone when here is a mile (LEAVE_M) away even at the nearest the position's own accuracy allows; a position vaguer
  // than SURE_M says nothing - nor does no night place. → { gone, distance (m, rounded) }
  var LEAVE_M = 1600, SURE_M = 400;
  function left(night, here) {
    if (!night || !num(night.lat) || !num(night.lon) || !here || !num(here.lat) || !num(here.lon)) return { gone: false, distance: null };
    var d = distance(night, here), acc = num(here.accuracy) && here.accuracy > 0 ? here.accuracy : 0;
    if (acc > SURE_M) return { gone: false, distance: Math.round(d) };
    return { gone: d - acc >= LEAVE_M, distance: Math.round(d) };
  }

  var api = { distance: distance, remember: remember, forget: forget, near: near, decide: decide, clean: clean, left: left, NEAR_M: NEAR_M, ASK_AGAIN_MS: ASK_AGAIN_MS, LEAVE_M: LEAVE_M };
  root.PMCLib = root.PMCLib || {};
  root.PMCLib.clubPlaces = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
