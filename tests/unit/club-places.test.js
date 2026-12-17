// 📍 The Club of the place (js/lib/club-places.js): the places remembered for each Club, and - back near one - the Club
// to offer (2026-12-16: "when I am using a club at a certain place and I go back to that place, it should go by
// default to that club. It should ask me though, if I want to switch club, if I'm in another club").
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../../js/lib/club-places.js");

// (two real-world spots some 1.6 km apart, and a point 60 m from the first)
const VAULT = { lat: 37.8044, lon: -122.2712 }, BAR = { lat: 37.8188, lon: -122.2689 };
const NEAR_VAULT = { lat: 37.80494, lon: -122.2712 };
const HOUR = 3600 * 1000, T0 = Date.UTC(2026, 11, 16, 20, 0);
const CLUBS = [{ id: "club-vault", name: "Georgian Vault" }, { id: "club-bar", name: "Le Bar du Coin" }];
const place = (id, name, at, where) => Object.assign({ id, name, at }, where);

test("distances: metres, the same point 0", () => {
  assert.equal(Math.round(P.distance(VAULT, VAULT)), 0);
  const d = P.distance(VAULT, NEAR_VAULT);
  assert.ok(d > 50 && d < 70, String(d));
  assert.ok(P.distance(VAULT, BAR) > 1500);
});

test("remembering: a new spot is added, the same spot only renewed, a Club keeps its four latest", () => {
  let list = P.remember([], place("club-vault", "Georgian Vault", T0, VAULT));
  assert.equal(list.length, 1);
  list = P.remember(list, place("club-vault", "Georgian Vault", T0 + HOUR, NEAR_VAULT));
  assert.equal(list.length, 1, "60 m away: the same spot");
  assert.equal(list[0].at, T0 + HOUR);
  list = P.remember(list, place("club-bar", "Le Bar du Coin", T0 + 2 * HOUR, BAR));
  assert.deepEqual(list.map((p) => p.id).sort(), ["club-bar", "club-vault"]);
  for (let i = 0; i < 6; i++) list = P.remember(list, place("club-vault", "Georgian Vault", T0 + (3 + i) * HOUR, { lat: 38 + i * 0.01, lon: -122 }));
  assert.equal(list.filter((p) => p.id === "club-vault").length, 4, "its four latest spots");
  assert.equal(list.filter((p) => p.id === "club-bar").length, 1);
  assert.equal(P.remember(list, { id: "x", lat: 999, lon: 0 }).length, list.length, "not a place: nothing added");
  assert.equal(P.forget(list, "club-vault").every((p) => p.id === "club-bar"), true);
});

test("a Club renamed: its places take the new name", () => {
  let list = P.remember([], place("club-vault", "The Vault", T0, VAULT));
  list = P.remember(list, place("club-vault", "Georgian Vault", T0 + HOUR, BAR));
  assert.deepEqual([...new Set(list.map((p) => p.name))], ["Georgian Vault"]);
});

test("back near a place: the Club of it - not from far, not from a position too vague", () => {
  const places = [place("club-vault", "Georgian Vault", T0, VAULT), place("club-bar", "Le Bar du Coin", T0, BAR)];
  assert.equal(P.near(places, Object.assign({ accuracy: 20 }, NEAR_VAULT)).id, "club-vault");
  assert.equal(P.near(places, Object.assign({ accuracy: 30 }, BAR)).id, "club-bar");
  assert.equal(P.near(places, { lat: 37.9, lon: -122.3, accuracy: 20 }), null);
  assert.equal(P.near(places, Object.assign({ accuracy: 5000 }, VAULT)), null, "somewhere within 5 km: nothing said");
  assert.equal(P.near(places, null), null);
  // 400 m away: only a position unsure by that much reaches it
  const off = { lat: VAULT.lat + 0.0036, lon: VAULT.lon };
  assert.equal(P.near(places, Object.assign({ accuracy: 10 }, off)), null);
  assert.equal(P.near(places, Object.assign({ accuracy: 250 }, off)).id, "club-vault");
});

test("two Clubs at one spot: the one played for there last", () => {
  const places = [place("club-vault", "Georgian Vault", T0, VAULT), place("club-bar", "Le Bar du Coin", T0 + HOUR, NEAR_VAULT)];
  assert.equal(P.near(places, Object.assign({ accuracy: 20 }, VAULT)).id, "club-bar");
});

test("what's offered: the place's Club when playing for another, or for none - never the one already played for", () => {
  const places = [place("club-vault", "Georgian Vault", T0, VAULT)];
  const here = Object.assign({ accuracy: 25 }, NEAR_VAULT);
  const base = { places, here, myClubs: CLUBS, declined: {}, now: T0 + 24 * HOUR };
  assert.deepEqual(P.decide(Object.assign({}, base, { currentId: "club-bar" })), { ask: true, near: "club-vault", id: "club-vault", name: "Georgian Vault", from: "club" });
  assert.deepEqual(P.decide(Object.assign({}, base, { currentId: "" })), { ask: true, near: "club-vault", id: "club-vault", name: "Georgian Vault", from: "none" });
  assert.equal(P.decide(Object.assign({}, base, { currentId: "club-vault" })).ask, false);
  assert.equal(P.decide(Object.assign({}, base, { currentId: "club-bar", here: Object.assign({ accuracy: 20 }, BAR) })).ask, false, "nowhere remembered");
  assert.equal(P.decide(Object.assign({}, base, { currentId: "club-bar", myClubs: [CLUBS[1]] })).ask, false, "a Club I'm no longer in");
});

test("turned down: not asked again for six hours, then asked", () => {
  const places = [place("club-vault", "Georgian Vault", T0, VAULT)];
  const base = { places, here: Object.assign({ accuracy: 25 }, VAULT), myClubs: CLUBS, currentId: "club-bar", declined: { "club-vault": T0 } };
  assert.equal(P.decide(Object.assign({}, base, { now: T0 + HOUR })).ask, false);
  assert.equal(P.decide(Object.assign({}, base, { now: T0 + 5.9 * HOUR })).ask, false);
  assert.equal(P.decide(Object.assign({}, base, { now: T0 + 6.1 * HOUR })).ask, true);
});

test("gone from the night's place: a mile away, surely - not nearer, not on a vague position", () => {
  const night = VAULT;
  assert.deepEqual(P.left(night, Object.assign({ accuracy: 20 }, NEAR_VAULT)).gone, false, "60 m: still there");
  assert.equal(P.left(night, Object.assign({ accuracy: 20 }, BAR)).gone, false, "1,614 m, sure to 20 m: maybe not a mile yet");
  assert.equal(P.left(night, Object.assign({ accuracy: 5 }, BAR)).gone, true, "1,614 m, sure to 5 m: a mile");
  const mileish = { lat: VAULT.lat + 0.0140, lon: VAULT.lon }; // (about 1,557 m north)
  assert.equal(P.left(night, Object.assign({ accuracy: 10 }, mileish)).gone, false, "just under a mile");
  const far = { lat: VAULT.lat + 0.02, lon: VAULT.lon }; // (about 2.2 km)
  assert.equal(P.left(night, Object.assign({ accuracy: 30 }, far)).gone, true);
  assert.equal(P.left(night, Object.assign({ accuracy: 350 }, far)).gone, true, "2.2 km, sure to 350 m: gone");
  assert.equal(P.left(night, Object.assign({ accuracy: 2000 }, far)).gone, false, "sure to 2 km only: nothing said");
  const edge = { lat: VAULT.lat + 0.0155, lon: VAULT.lon }; // (about 1,724 m)
  assert.equal(P.left(night, Object.assign({ accuracy: 200 }, edge)).gone, false, "1.7 km but maybe 1.5: not yet");
  assert.equal(P.left(null, Object.assign({ accuracy: 20 }, far)).gone, false, "no night place");
  assert.equal(P.left(night, null).gone, false);
  assert.ok(Math.abs(P.left(night, Object.assign({ accuracy: 20 }, far)).distance - 2224) < 20);
});
