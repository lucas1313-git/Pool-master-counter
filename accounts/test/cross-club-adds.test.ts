// ⏳ Players of other Clubs (2026-12-09, the signed-in night test: a cheating manager, "Raf", pulled players from other
// Clubs into his own without asking them; typing an email showed another Club and a rating). The owner's A6, one
// describe per rule - after every step the stored ratings are what replaying the counted games gives:
//   A6.1 adding a player who plays in a Club the caller doesn't manage makes a place that waits: the player (if linked)
//        or that Club's owner accepts or declines; until then her games there don't count, it isn't a Club she plays in;
//   A6.2 a ⏳ Club waiting for approval takes no player of another Club; a waiting place freezes nobody;
//   A6.3 candidates and import matches never show another Club's name, rating or contact - "a player with this email
//        exists - ask to add them?"; only owners and managers import;
//   A6.4 a linked player takes herself off the roster of a Club she never joined.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Harness } from './helpers.ts';
import { addPlayer, assertRatingsReplay, clubWorld, recordGame, recordOk, type Person } from './club-helpers.ts';
import { count, createSpace, expectStatus, person, spaceHarness } from './space-helpers.ts';

let h: Harness;
beforeEach(() => {
  h = spaceHarness();
});
afterEach(() => {
  h.close();
});

const rating = async (id: string) => (await h.db.prepare('SELECT rating, games FROM player_ratings WHERE player_id = ?1').bind(id).first<{ rating: number; games: number }>()) ?? { rating: 400, games: 0 };
const rowOf = async (client: Person['client'], spaceId: string, playerId: string) =>
  (await client.get(`/spaces/${spaceId}/players?inactive=1`)).json.players.find((p: any) => p.playerId === playerId);

/** Kayla: a player at Joe's with her email, linked to her own account (she asked, Joe's owner confirmed) - whose phone is TEST_PHONE. */
async function linkedKayla(w: Awaited<ReturnType<typeof clubWorld>>) {
  const kay = await person(h, 'kayla@example.com', 'Kayla');
  const kayla = await addPlayer(w.owner.client, w.spaceId, 'Kayla', { email: 'kayla@example.com' });
  expectStatus(await kay.client.post(`/players/${kayla}/claim`, {}), 202);
  expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${kayla}/link-requests/${kay.user.id}/confirm`, {}), 200);
  return { kay, kayla };
}

describe('A6.1 a player of a Club the caller doesn\'t manage: a place that waits for an Accept', () => {
  it('by id: that Club\'s owner accepts ("Bob wants to add Ann to Bar 2"); until then her games there don\'t count, nor is it a Club she plays in', async () => {
    const w = await clubWorld(h);
    const ann = await addPlayer(w.owner.client, w.spaceId, 'Ann', { email: 'ann@example.com', phone: '+1 514 555 0111' });
    const zed = await addPlayer(w.owner.client, w.spaceId, 'Zed');
    await recordOk(w.owner.client, w.spaceId, { winners: [ann], losers: [zed] });
    expectStatus(await w.owner.client.post(`/spaces/${w.barId}/players`, { name: 'Ann', playerId: ann }), 200, 'Joe\'s owner manages the bar: at once');
    // the bar's owner sees Ann (she's on his bar's roster) - but not Joe's, which he doesn't manage
    const bar2 = await createSpace(w.barOwner.client, 'Bar 2');
    const add = await w.barOwner.client.post(`/spaces/${bar2.id}/players`, { name: 'Annie', playerId: ann });
    expectStatus(add, 200);
    assert.deepEqual([add.json.matched, add.json.pending, add.json.player.pending, add.json.player.rating, add.json.player.contact], ['existing', true, true, null, undefined]);
    const row = await rowOf(w.barOwner.client, bar2.id, ann);
    assert.deepEqual([row.pending, row.rating, row.contact], [true, null, undefined], 'nothing of her while she waits');
    // games with her there: recorded, never counted until she's accepted
    const yan = await addPlayer(w.barOwner.client, bar2.id, 'Yan');
    const before = await rating(ann);
    for (let i = 0; i < 3; i++) assert.equal((await recordOk(w.barOwner.client, bar2.id, { winners: [ann], losers: [yan] })).counted, false);
    assert.deepEqual(await rating(ann), before);
    await assertRatingsReplay(h, 'waiting');
    assert.deepEqual((await w.barOwner.client.get(`/players/${ann}`)).json.player.clubs.map((c: any) => c.name), ['Bar Club'], '"Plays in": not Bar 2 yet');
    // who answers: Joe's owner (she has no account) - "Bob wants to add Ann to Bar 2", her name in his Club
    const asked = (await w.owner.client.get('/players/requests')).json.rosterRequests;
    assert.deepEqual(asked, [{ spaceId: bar2.id, clubName: 'Bar 2', serial: 'C-000003', playerId: ann, playerName: 'Ann', requestedBy: { name: 'Bob Barowner' }, requestedAt: h.now, as: 'owner' }]);
    assert.deepEqual((await w.barOwner.client.get('/players/requests')).json.rosterRequests, [], 'never the one who asked');
    assert.deepEqual((await w.manager.client.get('/players/requests')).json.rosterRequests, [], "a manager isn't the owner");
    const path = `/players/${ann}/roster-requests/${bar2.id}`;
    expectStatus(await w.barOwner.client.post(`${path}/accept`, {}), 404);
    expectStatus(await w.manager.client.post(`${path}/accept`, {}), 404);
    // both Clubs' Activity: Bar 2 (how), Joe's and the bar (which Club asks)
    const joeEv = (await w.owner.client.get(`/spaces/${w.spaceId}/events`)).json.events.find((e: any) => e.type === 'roster_request_created');
    assert.deepEqual([joeEv.detail, joeEv.info], [`from:${bar2.id}`, { playerName: 'Ann', club: { name: 'Bar 2', serial: 'C-000003' } }]);
    const askEv = (await w.barOwner.client.get(`/spaces/${bar2.id}/events`)).json.events.find((e: any) => e.type === 'roster_request_created');
    assert.deepEqual([askEv.detail, askEv.info], ['existing', { playerName: 'Annie' }]);
    // accepted: on the roster, her games there count now
    const ok = await w.owner.client.post(`${path}/accept`, {});
    expectStatus(ok, 200);
    assert.equal(ok.json.ratingsPending, false);
    assert.equal((await rating(ann)).games, before.games + 3);
    await assertRatingsReplay(h, 'accepted');
    assert.equal((await rowOf(w.barOwner.client, bar2.id, ann)).pending, false);
    assert.deepEqual((await w.barOwner.client.get(`/players/${ann}`)).json.player.clubs.map((c: any) => c.name).sort(), ['Bar 2', 'Bar Club']);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_events WHERE type = 'roster_request_accepted'"), 3, 'Bar 2, Joe\'s and the bar');
    expectStatus(await w.owner.client.post(`${path}/accept`, {}), 404, 'answered already');
  });

  it('the automatic match of a linked player: she decides ("Raf wants to add you to Le Bar du Coin"); declined, she\'s off that roster and its games never count', async () => {
    const w = await clubWorld(h);
    const { kay, kayla } = await linkedKayla(w);
    const raf = await person(h, 'raf@example.com', 'Raf');
    const coin = await createSpace(raf.client, 'Le Bar du Coin');
    const add = await raf.client.post(`/spaces/${coin.id}/players`, { name: 'K', email: 'kayla@example.com', phone: '+1 (555) 010-0000' });
    expectStatus(add, 200);
    assert.deepEqual([add.json.matched, add.json.pending], ['auto', true]);
    assert.deepEqual([add.json.player.rating, add.json.player.ratingGames, add.json.player.contact], [null, null, undefined], 'no rating, no contact');
    const mine = (await kay.client.get('/players/requests')).json.rosterRequests;
    assert.deepEqual(mine.map((q: any) => [q.as, q.clubName, q.requestedBy.name, q.playerName]), [['player', 'Le Bar du Coin', 'Raf', null]]);
    assert.deepEqual((await w.owner.client.get('/players/requests')).json.rosterRequests, [], 'she has an account: hers to answer, not her Club owner\'s');
    expectStatus(await w.owner.client.post(`/players/${kayla}/roster-requests/${coin.id}/accept`, {}), 404);
    const mo = await addPlayer(raf.client, coin.id, 'Mo');
    for (let i = 0; i < 2; i++) await recordOk(raf.client, coin.id, { winners: [mo], losers: [kayla] });
    expectStatus(await kay.client.post(`/players/${kayla}/roster-requests/${coin.id}/decline`, {}), 200);
    assert.equal(await rowOf(raf.client, coin.id, kayla), undefined, 'off the roster');
    assert.deepEqual(await rating(kayla), { rating: 400, games: 0 }, 'the games recorded while she waited never count');
    assert.equal((await recordGame(raf.client, coin.id, { winners: [mo], losers: [kayla] })).status, 400, 'nor can more be recorded with her there');
    await assertRatingsReplay(h, 'declined');
    // asked again: waiting again - and accepting counts the games recorded since the first request
    expectStatus(await raf.client.post(`/spaces/${coin.id}/players`, { name: 'K', email: 'kayla@example.com', phone: '+1 (555) 010-0000' }), 200);
    assert.equal((await rowOf(raf.client, coin.id, kayla)).pending, true);
    expectStatus(await kay.client.post(`/players/${kayla}/roster-requests/${coin.id}/accept`, {}), 200);
    assert.equal((await rating(kayla)).games, 2);
    await assertRatingsReplay(h, 'accepted after all');
  });
});

describe('A6.2 a ⏳ Club takes no player of another Club; a waiting place freezes nobody', () => {
  it('403 club_pending_approval from a Club waiting for approval', async () => {
    h.close();
    h = spaceHarness({ env: { NEW_CLUB_RATINGS: 'approval' } });
    const w = await clubWorld(h);
    await h.db.prepare("UPDATE spaces SET ratings_mode = 'counted'").run();
    const ann = await addPlayer(w.owner.client, w.spaceId, 'Ann', { email: 'ann@example.com', phone: '+1 514 555 0111' });
    expectStatus(await w.owner.client.post(`/spaces/${w.barId}/players`, { name: 'Ann', playerId: ann }), 200);
    const fresh = await createSpace(w.barOwner.client, 'Fresh');
    assert.equal((await w.barOwner.client.get(`/spaces/${fresh.id}`)).json.space.ratingsMode, 'pending');
    for (const body of [{ name: 'Ann', playerId: ann }, { name: 'Ann', email: 'ann@example.com', phone: '+15145550111' }]) {
      const r = await w.barOwner.client.post(`/spaces/${fresh.id}/players`, body);
      expectStatus(r, 403, JSON.stringify(body));
      assert.equal(r.json.error, 'club_pending_approval');
    }
    expectStatus(await w.barOwner.client.post(`/spaces/${fresh.id}/players`, { name: 'Newbie' }), 201, 'new players are fine');
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM club_players WHERE space_id = ?1', fresh.id), 1);
  });

  it("a place waiting in Raf's Club doesn't stop Joe's owner managing every Club of hers", async () => {
    const w = await clubWorld(h);
    const ann = await addPlayer(w.owner.client, w.spaceId, 'Ann', { email: 'ann@example.com', phone: '+1 514 555 0111' });
    const bo = await addPlayer(w.owner.client, w.spaceId, 'Bo');
    await recordOk(w.owner.client, w.spaceId, { winners: [ann], losers: [bo] });
    const raf = await person(h, 'raf@example.com', 'Raf');
    const coin = await createSpace(raf.client, 'Le Bar du Coin');
    expectStatus(await raf.client.post(`/spaces/${coin.id}/players`, { name: 'Ann', email: 'ann@example.com', phone: '+15145550111' }), 200);
    // Joe's owner still owns every Club she plays in; Raf, who owns his own, isn't one of hers
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${ann}/update`, { phone: '+1 514 555 0112' }), 200);
    const dup = await addPlayer(w.owner.client, w.spaceId, 'Ann twice');
    expectStatus(await w.owner.client.post('/players/merge', { fromPlayerId: dup, intoPlayerId: ann }), 200);
    const r = await raf.client.post(`/spaces/${coin.id}/players/${ann}/update`, { email: 'raf.sock@example.test' });
    expectStatus(r, 403);
    assert.equal(r.json.error, 'contact_owner_only');
    assert.equal((await raf.client.get(`/players/${ann}`)).status, 404, 'nor does it show him anything of her');
  });
});

describe('A6.3 never another Club\'s name, rating or contact: "a player with this email exists - ask to add them?"', () => {
  it('candidates say only that one exists; asking makes the place that waits; nothing else leaks', async () => {
    const w = await clubWorld(h);
    const ann = await addPlayer(w.owner.client, w.spaceId, 'Ann', { email: 'ann@example.com', phone: '+1 514 555 0111' });
    const zed = await addPlayer(w.owner.client, w.spaceId, 'Zed');
    await recordOk(w.owner.client, w.spaceId, { winners: [ann], losers: [zed] });
    const raf = await person(h, 'raf@example.com', 'Raf');
    const coin = await createSpace(raf.client, 'Le Bar du Coin');
    const c = await raf.client.post(`/spaces/${coin.id}/players/candidates`, { name: 'Ann', email: 'ann@example.com' });
    expectStatus(c, 200);
    assert.deepEqual(c.json.candidates, [{ playerId: null, exists: true, match: ['email'], automatic: false, askToAdd: true }]);
    for (const secret of [ann, "Joe's", 'C-000001', '+15145550111', 'rating']) assert.ok(!JSON.stringify(c.json).includes(secret), `no ${secret}`);
    // nobody with it: nothing
    assert.deepEqual((await raf.client.post(`/spaces/${coin.id}/players/candidates`, { email: 'nobody@example.com' })).json.candidates, []);
    // "ask to add them?"
    const asked = await raf.client.post(`/spaces/${coin.id}/players`, { name: 'Ann', email: 'ann@example.com', ask: true });
    expectStatus(asked, 200);
    assert.deepEqual([asked.json.matched, asked.json.pending, asked.json.player.rating, asked.json.player.contact], ['asked', true, null, undefined]);
    assert.equal((await w.owner.client.get('/players/requests')).json.rosterRequests[0].playerId, ann);
    expectStatus(await raf.client.post(`/spaces/${coin.id}/players`, { name: 'X', email: 'nobody@example.com', ask: true }), 404);
    expectStatus(await raf.client.post(`/spaces/${coin.id}/players`, { name: 'X', ask: true }), 400);
    expectStatus(await raf.client.post(`/spaces/${coin.id}/players`, { name: 'X', email: 'ann@example.com', ask: 'yes' }), 400);
  });

  it('an import\'s automatic match of someone else\'s player: "ask to add them?" - merged, her place waits; only owners and managers import', async () => {
    const w = await clubWorld(h);
    const ann = await addPlayer(w.owner.client, w.spaceId, 'Ann', { email: 'ann@example.com', phone: '+1 514 555 0111' });
    const raf = await person(h, 'raf@example.com', 'Raf');
    expectStatus(await raf.client.post('/imports', {}), 403, 'no Club of his to manage yet');
    expectStatus(await w.player.client.post('/imports', {}), 403, 'a player of a Club');
    const coin = await createSpace(raf.client, 'Le Bar du Coin');
    const imp = await raf.client.post('/imports', { label: 'old phone' });
    expectStatus(imp, 201);
    const id = imp.json.import.id;
    const ts = new Date(h.now - 40 * 86_400_000).toISOString();
    expectStatus(await raf.client.post(`/imports/${id}/batches`, {
      contacts: { Annie: { email: 'ann@example.com', phone: '+1 514 555 0111' } },
      gameHistory: [{ ts, gameType: '8ball', winnerNames: ['Raf'], opponentNames: ['Annie'] }],
    }), 200);
    const s = await raf.client.get(`/imports/${id}`);
    expectStatus(s, 200);
    const annie = s.json.players.find((p: any) => p.key === 'annie');
    assert.deepEqual(annie.automatic, { playerId: ann, visible: false, askToAdd: true });
    assert.deepEqual(annie.candidates, []);
    for (const secret of ["Joe's", 'C-000001', 'Ann"', 'rating']) assert.ok(!JSON.stringify(s.json).includes(secret), `no ${secret}`);
    const m = await raf.client.post(`/imports/${id}/merge`, { spaceId: coin.id, players: [{ key: 'annie', playerId: ann }, { key: 'raf', new: true }] });
    expectStatus(m, 200);
    assert.equal((await rowOf(raf.client, coin.id, ann)).pending, true);
    assert.deepEqual(await rating(ann), { rating: 400, games: 0 }, 'the imported game waits for her Accept');
    assert.equal((await w.owner.client.get('/players/requests')).json.rosterRequests[0].clubName, 'Le Bar du Coin');
    expectStatus(await w.owner.client.post(`/players/${ann}/roster-requests/${coin.id}/accept`, {}), 200);
    assert.equal((await rating(ann)).games, 1);
    await assertRatingsReplay(h, 'import accepted');
  });
});

describe('A6.4 "Remove me from this roster" - a Club she never joined', () => {
  it('her player off that roster (games stay), audited there; put back, she\'s asked again; never a Club she is a member of', async () => {
    const w = await clubWorld(h);
    const { kay, kayla } = await linkedKayla(w);
    expectStatus(await kay.client.post('/spaces/join', { inviteCode: w.inviteCode }), 200);
    // Joe's owner manages the bar: Kayla on its roster at once - a Club she never joined
    expectStatus(await w.owner.client.post(`/spaces/${w.barId}/players`, { name: 'Kayla', playerId: kayla }), 200);
    const zed = await addPlayer(w.owner.client, w.barId, 'Zed');
    await recordOk(w.owner.client, w.barId, { winners: [kayla], losers: [zed] });
    const me = (await kay.client.get('/players/me')).json.player;
    assert.deepEqual(me.clubs.map((c: any) => [c.name, c.member]).sort(), [['Bar Club', false], ["Tuesday 8-Ball at Joe's", true]]);
    expectStatus(await kay.client.post(`/players/me/clubs/${w.spaceId}/leave`, {}), 404, 'a member leaves the Club itself');
    expectStatus(await w.owner.client.post(`/players/me/clubs/${w.barId}/leave`, {}), 404, 'no player of his there');
    expectStatus(await kay.client.post(`/players/me/clubs/${w.barId}/leave`, {}), 200);
    assert.deepEqual((await kay.client.get('/players/me')).json.player.clubs.map((c: any) => c.name), ["Tuesday 8-Ball at Joe's"]);
    const row = await rowOf(w.barOwner.client, w.barId, kayla);
    assert.deepEqual([row.active, row.left, row.contact, row.rating], [false, true, undefined, null]);
    assert.equal((await rating(kayla)).games, 1, 'her games stay');
    const ev = (await w.barOwner.client.get(`/spaces/${w.barId}/events`)).json.events.find((e: any) => e.type === 'club_player_left');
    assert.deepEqual([ev.actor.userId, ev.targetPlayerId, ev.info], [kay.user.id, kayla, { playerName: 'Kayla' }]);
    expectStatus(await kay.client.post(`/players/me/clubs/${w.barId}/leave`, {}), 404, 'once');
    // the bar puts her back: she's asked first
    expectStatus(await w.barOwner.client.post(`/spaces/${w.barId}/players/${kayla}/update`, { active: true }), 200);
    assert.equal((await rowOf(w.barOwner.client, w.barId, kayla)).pending, true);
    assert.deepEqual((await kay.client.get('/players/requests')).json.rosterRequests.map((q: any) => q.clubName), ['Bar Club']);
    assert.equal((await rating(kayla)).games, 1, 'her old game there still counts while she\'s asked');
    expectStatus(await kay.client.post(`/players/${kayla}/roster-requests/${w.barId}/accept`, {}), 200);
    assert.equal((await rowOf(w.barOwner.client, w.barId, kayla)).active, true);
    await assertRatingsReplay(h, 'back');
  });
});
