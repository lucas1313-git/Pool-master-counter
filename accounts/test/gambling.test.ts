// 💰 Gambling in a Club (src/gambling-routes.ts, migration 0020; the owner, 2026-12-30: "each player shall be able to
// see this section, concerning their name. club admins can see all names for their club. super admins should be able
// to see all names or filter by clubs" - "managers and the two players can record payments"). Luc, Bob, Cid and Dee on
// the Club's roster; the world's player account is Bob.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Harness } from './helpers.ts';
import { addPlayer, clubWorld, recordOk, type ClubWorld } from './club-helpers.ts';
import { expectStatus, spaceHarness } from './space-helpers.ts';

/** The reply, its status checked. */
function ok<R extends { status: number }>(r: R, status: number, label?: string): R & { json: any } {
  expectStatus(r as never, status, label);
  return r as R & { json: any };
}

let h: Harness;
beforeEach(() => {
  h = spaceHarness();
});
afterEach(() => {
  h.close();
});

interface Club {
  w: ClubWorld;
  luc: string;
  bob: string;
  cid: string;
  dee: string;
  g: Record<string, string>;
  S: string;
}

/** The roster, Bob linked to the world's player, four games, Luc, Bob and Cid playing for money (Dee doesn't). */
async function club(): Promise<Club> {
  const w = await clubWorld(h);
  const S = `/spaces/${w.spaceId}`;
  const luc = await addPlayer(w.owner.client, w.spaceId, 'Luc');
  const bob = await addPlayer(w.owner.client, w.spaceId, 'Bob');
  const cid = await addPlayer(w.owner.client, w.spaceId, 'Cid');
  const dee = await addPlayer(w.owner.client, w.spaceId, 'Dee');
  // (a typed address never links by itself: the account asks, a manager confirms - as test/club-permissions.test.ts)
  await h.db.prepare('UPDATE players SET email_norm = ?1, phone_norm = NULL WHERE id = ?2').bind(w.player.user.email, bob).run();
  ok(await w.player.client.post(`/players/${bob}/claim`, {}), 202);
  ok(await w.owner.client.post(`${S}/players/${bob}/link-requests/${w.player.user.id}/confirm`, {}), 200);
  const id = (game: any) => (game.gameId ?? game.id) as string;
  const g = {
    lucBob: id(await recordOk(w.manager.client, w.spaceId, { winners: [luc], losers: [bob], ballsLeftOnTable: 3 })),
    bobLuc: id(await recordOk(w.manager.client, w.spaceId, { winners: [bob], losers: [luc], ballsLeftOnTable: 2 })),
    lucCid: id(await recordOk(w.manager.client, w.spaceId, { winners: [luc], losers: [cid], gameType: '9ball' })),
    lucDee: id(await recordOk(w.manager.client, w.spaceId, { winners: [luc], losers: [dee], ballsLeftOnTable: 5 })),
  };
  for (const p of [luc, bob, cid]) ok(await w.manager.client.post(`${S}/gambling/players`, { playerId: p, on: true }), 200, 'marked');
  return { w, luc, bob, cid, dee, g, S };
}

describe('💰 Gambling: who sees what', () => {
  it("the Club's owner and managers: every money game (Dee's isn't one), the defaults, all of it theirs to change", async () => {
    const { w, luc, bob, cid, g, S } = await club();
    for (const who of [w.owner, w.manager]) {
      const r = ok(await who.client.get(`${S}/gambling`), 200).json;
      assert.equal(r.sees, 'all');
      assert.deepEqual(r.settings, { countBalls: true, ballPrice: 1, winPrices: {}, currency: '$', from: '' });
      assert.deepEqual(r.players.map((p: any) => p.name).sort(), ['Bob', 'Cid', 'Luc']);
      assert.deepEqual(r.games.map((x: any) => x.gameId), [g.lucBob, g.bobLuc, g.lucCid]);
      const first = r.games[0];
      assert.deepEqual([first.winners, first.losers, first.ballsLeft, first.gameType, first.excluded, first.fixed], [[luc], [bob], 3, '8ball', false, false]);
      assert.equal(r.names[cid], 'Cid');
      assert.deepEqual(r.may, { settings: true, players: true, games: true, pay: 'all' });
    }
  });

  it('a player: only the lines with their own name - their games, their payments, the players in them', async () => {
    const { w, luc, bob, cid, g, S } = await club();
    ok(await w.manager.client.post(`${S}/gambling/payments`, { from: cid, to: luc, amount: 5 }), 201);
    ok(await w.manager.client.post(`${S}/gambling/payments`, { from: bob, to: luc, amount: 2.5 }), 201);
    const r = ok(await w.player.client.get(`${S}/gambling`), 200).json;
    assert.equal(r.sees, 'mine');
    assert.equal(r.me, bob);
    assert.deepEqual(r.games.map((x: any) => x.gameId), [g.lucBob, g.bobLuc], "Luc v Cid isn't Bob's");
    assert.deepEqual(r.payments.map((p: any) => [p.from, p.to, p.amount]), [[bob, luc, 2.5]], "Cid's payment isn't Bob's");
    assert.deepEqual(r.players.map((p: any) => p.name).sort(), ['Bob', 'Luc']);
    assert.equal(r.names[cid], undefined, 'Cid not named to Bob');
    assert.deepEqual(r.may, { settings: false, players: false, games: false, pay: 'mine' });
  });

  it("a member with no player of their own sees nothing; an outsider, nothing at all", async () => {
    const { w, S } = await club();
    // (the world's manager has no player linked)
    ok(await w.owner.client.post(`${S}/members/${w.manager.user.id}/role`, { role: 'player' }), 200);
    const r = ok(await w.manager.client.get(`${S}/gambling`), 200).json;
    assert.deepEqual([r.sees, r.me, r.games.length, r.payments.length, r.players.length, r.may.pay], ['mine', null, 0, 0, 0, 'none']);
    ok(await w.outsider.client.get(`${S}/gambling`), 404);
  });

  it('a super manager: any Club, all of it - and the list of Clubs with money games to filter by', async () => {
    const { w, S } = await club();
    const r = ok(await w.admin.client.get(`${S}/gambling`), 200).json;
    assert.equal(r.sees, 'all');
    assert.equal(r.games.length, 3);
    const list = ok(await w.admin.client.get('/gambling/clubs'), 200).json;
    assert.deepEqual(list.clubs.map((x: any) => x.id), [w.spaceId], "the bar has none");
    ok(await w.owner.client.get('/gambling/clubs'), 403, 'not a super manager');
  });
});

describe('💰 Gambling: who changes what', () => {
  it('the prices: the owner and managers (checked); a player, no', async () => {
    const { w, S } = await club();
    const r = ok(await w.manager.client.post(`${S}/gambling/settings`, { countBalls: false, ballPrice: 0.5, winPrices: { '9ball': 10, '8ball': 1.25 }, currency: '€', from: '2026-12-01' }), 200).json;
    assert.deepEqual(r.settings, { countBalls: false, ballPrice: 0.5, winPrices: { '9ball': 10, '8ball': 1.25 }, currency: '€', from: '2026-12-01' });
    // (a part sent: the rest kept; from emptied: every game)
    const r2 = ok(await w.owner.client.post(`${S}/gambling/settings`, { from: '' }), 200).json;
    assert.deepEqual([r2.settings.from, r2.settings.currency, r2.settings.winPrices['9ball']], ['', '€', 10]);
    ok(await w.player.client.post(`${S}/gambling/settings`, { ballPrice: 2 }), 403);
    for (const bad of [{ ballPrice: -1 }, { ballPrice: 'x' }, { winPrices: { 'Bad Type': 1 } }, { winPrices: [1] }, { currency: '<b>' }, { currency: 'ABCD' }, { from: '29/12/2026' }, { colour: 'red' }]) {
      ok(await w.owner.client.post(`${S}/gambling/settings`, bad), 400, JSON.stringify(bad));
    }
  });

  it('who plays for money: the owner and managers; a player of another Club, no such player', async () => {
    const { w, dee, cid, S } = await club();
    ok(await w.player.client.post(`${S}/gambling/players`, { playerId: dee, on: true }), 403);
    ok(await w.owner.client.post(`${S}/gambling/players`, { playerId: dee, on: true }), 200);
    ok(await w.owner.client.post(`${S}/gambling/players`, { playerId: cid, on: false }), 200);
    const r = ok(await w.owner.client.get(`${S}/gambling`), 200).json;
    assert.deepEqual(r.players.map((p: any) => p.name).sort(), ['Bob', 'Dee', 'Luc']);
    assert.equal(r.games.length, 3, 'Luc v Dee now, Luc v Cid no more');
    const stranger = await addPlayer(w.barOwner.client, w.barId, 'Stranger');
    ok(await w.owner.client.post(`${S}/gambling/players`, { playerId: stranger, on: true }), 404, "not on this Club's roster");
  });

  it("a game's correction for the money count - balls left, left out - by the owner and managers; the game itself unchanged", async () => {
    const { w, g, S } = await club();
    ok(await w.player.client.post(`${S}/gambling/games/${g.lucBob}`, { ballsLeft: 6 }), 403);
    ok(await w.manager.client.post(`${S}/gambling/games/${g.lucBob}`, { ballsLeft: 6 }), 200);
    ok(await w.manager.client.post(`${S}/gambling/games/${g.bobLuc}`, { excluded: true }), 200);
    let r = ok(await w.owner.client.get(`${S}/gambling`), 200).json;
    const [a, b] = r.games;
    assert.deepEqual([a.ballsLeft, a.gameBallsLeft, a.fixed, b.excluded], [6, 3, true, true]);
    const game = ok(await w.owner.client.get(`${S}/games/${g.lucBob}`), 200).json.game;
    assert.equal(game.ballsLeftOnTable ?? game.ballsLeft, 3, "the game's own balls left untouched");
    // (put back: the game's own again)
    ok(await w.manager.client.post(`${S}/gambling/games/${g.lucBob}`, { ballsLeft: null }), 200);
    r = ok(await w.owner.client.get(`${S}/gambling`), 200).json;
    assert.deepEqual([r.games[0].ballsLeft, r.games[0].fixed], [3, false]);
    ok(await w.manager.client.post(`${S}/gambling/games/${g.lucBob}`, { ballsLeft: 16 }), 400);
    ok(await w.manager.client.post(`${S}/gambling/games/${g.lucBob}`, {}), 400);
  });

  it('a payment: the owner, a manager, or one of the two players - recorded and taken back; anyone else, no', async () => {
    const { w, luc, bob, cid, S } = await club();
    // Bob (the world's player) pays Luc: his own
    const p1 = ok(await w.player.client.post(`${S}/gambling/payments`, { from: bob, to: luc, amount: 4, all: true }), 201).json.payment;
    assert.deepEqual([p1.from, p1.to, p1.amount, p1.all, p1.mine], [bob, luc, 4, true, true]);
    // Luc to Bob is his too (he's one of the two)
    ok(await w.player.client.post(`${S}/gambling/payments`, { from: luc, to: bob, amount: 1 }), 201);
    // Cid to Luc isn't
    ok(await w.player.client.post(`${S}/gambling/payments`, { from: cid, to: luc, amount: 3 }), 403);
    const p3 = ok(await w.manager.client.post(`${S}/gambling/payments`, { from: cid, to: luc, amount: 3 }), 201).json.payment;
    // taking back: Bob his, not Cid's
    ok(await w.player.client.post(`${S}/gambling/payments/${p3.id}/remove`, {}), 403);
    ok(await w.player.client.post(`${S}/gambling/payments/${p1.id}/remove`, {}), 200);
    ok(await w.player.client.post(`${S}/gambling/payments/${p1.id}/remove`, {}), 404, 'gone');
    const r = ok(await w.owner.client.get(`${S}/gambling`), 200).json;
    assert.deepEqual(r.payments.map((p: any) => [p.from, p.to, p.amount]), [[luc, bob, 1], [cid, luc, 3]]);
    for (const bad of [{ from: bob, to: bob, amount: 1 }, { from: bob, to: luc, amount: 0 }, { from: bob, to: luc, amount: -2 }, { from: bob, to: luc }, { from: 'x', to: luc, amount: 1 }]) {
      const s = (await w.owner.client.post(`${S}/gambling/payments`, bad)).status;
      assert.ok(s === 400, `${JSON.stringify(bad)}: ${s}`);
    }
    ok(await w.outsider.client.post(`${S}/gambling/payments`, { from: bob, to: luc, amount: 1 }), 404);
  });
});

describe('💰 Gambling: merges and take-backs', () => {
  it('a marked player merged into another: the mark and the payments follow (and the games already do)', async () => {
    const { w, luc, bob, S } = await club();
    const luc2 = await addPlayer(w.owner.client, w.spaceId, 'Lucas');
    ok(await w.manager.client.post(`${S}/gambling/payments`, { from: bob, to: luc, amount: 2 }), 201);
    ok(await w.owner.client.post('/players/merge', { fromPlayerId: luc, intoPlayerId: luc2 }), 200);
    const r = ok(await w.owner.client.get(`${S}/gambling`), 200).json;
    assert.ok(r.players.some((p: any) => p.playerId === luc2), 'Lucas marked now');
    assert.ok(!r.players.some((p: any) => p.playerId === luc), 'the old id gone');
    assert.deepEqual(r.payments.map((p: any) => [p.from, p.to]), [[bob, luc2]]);
    assert.ok(r.games.every((x: any) => !x.winners.includes(luc) && !x.losers.includes(luc)));
    assert.equal(r.games.length, 3);
  });

  it('a game taken back: no longer a money game', async () => {
    const { w, g, S } = await club();
    ok(await w.owner.client.post(`${S}/games/${g.lucBob}/void`, { reason: 'wrong winner' }), 200);
    const r = ok(await w.owner.client.get(`${S}/gambling`), 200).json;
    assert.deepEqual(r.games.map((x: any) => x.gameId), [g.bobLuc, g.lucCid]);
  });
});
