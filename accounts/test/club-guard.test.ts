// 🛡 Made-up Clubs kept out of the ratings (2026-12-09, the owner: "i need as a super admin to be able to delete a club.
// this club should go in the graveyard till completely deleted. when i do so, i want to be able to keep or delete the
// players of these clubs. if I delete them, they are to go to the graveyard, i need to be able to delete all the
// ratings related to these players, this is in case some admin creates a fake club and use fake players to hack the
// system" - with ⏳ new Clubs counting after approval, 🚫 a "don't count for ratings" switch, 🚩 flags). After every
// step the stored ratings are what replaying the counted games gives (assertRatingsReplay).
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Harness } from './helpers.ts';
import { addPlayer, assertRatingsReplay, recordOk } from './club-helpers.ts';
import { createSpace, expectStatus, joinVia, person, siteManagerPerson, spaceHarness } from './space-helpers.ts';

let h: Harness;
afterEach(() => {
  h.close();
});

const rating = async (id: string) => (await h.db.prepare('SELECT rating, games FROM player_ratings WHERE player_id = ?1').bind(id).first<{ rating: number; games: number }>()) ?? { rating: 400, games: 0 };
const counted = async (spaceId: string) => (await h.db.prepare('SELECT COUNT(*) AS n FROM games WHERE space_id = ?1 AND counted = 1').bind(spaceId).first<{ n: number }>())!.n;

describe('⏳ a new Club counts once a super manager approves it (NEW_CLUB_RATINGS "approval")', () => {
  beforeEach(() => {
    h = spaceHarness({ env: { NEW_CLUB_RATINGS: 'approval' } });
  });

  it("its games show on its own Leaderboard but move nobody's rating until ✅ approved; a super manager's own Club counts at once", async () => {
    const boss = await siteManagerPerson(h, 'boss@example.com', 'The Boss');
    const olive = await person(h, undefined, 'Olive Owner');
    const club = await createSpace(olive.client, 'New Club');
    expectStatus(club.reply, 201);
    assert.equal((await olive.client.get(`/spaces/${club.id}`)).json.space.ratingsMode, 'pending');
    const ana = await addPlayer(olive.client, club.id, 'Ana');
    const bo = await addPlayer(olive.client, club.id, 'Bo');
    for (let i = 0; i < 3; i++) await recordOk(olive.client, club.id, { winners: [ana], losers: [bo] });
    assert.equal(await counted(club.id), 0, 'nothing counted while waiting');
    assert.deepEqual(await rating(ana), { rating: 400, games: 0 });
    const lb = await olive.client.get(`/spaces/${club.id}/leaderboard`);
    expectStatus(lb, 200);
    assert.equal(lb.json.players.find((p: any) => p.playerId === ana).wins, 3, "its own Leaderboard still has Ana's 3 wins");
    await assertRatingsReplay(h, 'waiting');

    expectStatus(await olive.client.post(`/admin/spaces/${club.id}/ratings`, { mode: 'counted' }), 403, 'not a super manager');
    const ok = await boss.client.post(`/admin/spaces/${club.id}/ratings`, { mode: 'counted' });
    expectStatus(ok, 200, 'approved');
    assert.equal(await counted(club.id), 3);
    assert.equal((await rating(ana)).games, 3);
    assert.ok((await rating(ana)).rating > 400);
    await assertRatingsReplay(h, 'approved');

    const own = await createSpace(boss.client, "Boss's Club");
    assert.equal((await boss.client.get(`/spaces/${own.id}`)).json.space.ratingsMode, 'counted');
  });
});

describe('🛡 the guard (super managers)', () => {
  beforeEach(() => {
    h = spaceHarness();
  });

  it('🚫 "don\'t count for ratings": the Club kept, its games out of every rating - and back', async () => {
    const boss = await siteManagerPerson(h, 'boss@example.com', 'The Boss');
    const olive = await person(h, undefined, 'Olive Owner');
    const club = await createSpace(olive.client, 'Practice');
    const ana = await addPlayer(olive.client, club.id, 'Ana');
    const bo = await addPlayer(olive.client, club.id, 'Bo');
    for (let i = 0; i < 4; i++) await recordOk(olive.client, club.id, { winners: [ana], losers: [bo] });
    const before = await rating(ana);
    assert.equal(before.games, 4);
    expectStatus(await boss.client.post(`/admin/spaces/${club.id}/ratings`, { mode: 'excluded' }), 200);
    assert.deepEqual(await rating(ana), { rating: 400, games: 0 });
    await assertRatingsReplay(h, 'excluded');
    const lb = await olive.client.get(`/spaces/${club.id}/leaderboard`);
    assert.equal(lb.json.players.find((p: any) => p.playerId === ana).wins, 4, 'its Leaderboard still works');
    const list = await boss.client.get('/admin/spaces?deleted=none');
    assert.equal(list.json.spaces.find((s: any) => s.id === club.id).ratingsMode, 'excluded');
    expectStatus(await boss.client.post(`/admin/spaces/${club.id}/ratings`, { mode: 'counted' }), 200);
    assert.deepEqual(await rating(ana), before);
    await assertRatingsReplay(h, 'counted again');
  });

  it("a made-up Club: a real player's wins over made-up ones go with it, its made-up players to the 🪦 Graveyard - restored, deleted, removed for good", async () => {
    const boss = await siteManagerPerson(h, 'boss@example.com', 'The Boss');
    const olive = await person(h, undefined, 'Olive Owner');
    const xavier = await person(h, undefined, 'Xavier Cheat');
    // the real Club: Ana and Bo play, Xavier a manager there
    const real = await createSpace(olive.client, 'Real Club');
    await joinVia(olive.client, xavier.client, real.id, real.inviteCode, 'manager');
    const ana = await addPlayer(olive.client, real.id, 'Ana', { email: 'ana@example.com', phone: '+1 514 555 0101' });
    const bo = await addPlayer(olive.client, real.id, 'Bo');
    for (let i = 0; i < 3; i++) await recordOk(olive.client, real.id, { winners: [ana], losers: [bo] });
    await recordOk(olive.client, real.id, { winners: [bo], losers: [ana] });
    const honest = await rating(ana);
    // the made-up Club: Ana (by id) against three made-up players, 12 wins
    const fake = await createSpace(xavier.client, 'Totally Real Club');
    expectStatus(await xavier.client.post(`/spaces/${fake.id}/players`, { name: 'Ana', playerId: ana }), 200);
    const f = [await addPlayer(xavier.client, fake.id, 'Fake 1'), await addPlayer(xavier.client, fake.id, 'Fake 2'), await addPlayer(xavier.client, fake.id, 'Fake 3')];
    for (let i = 0; i < 12; i++) await recordOk(xavier.client, fake.id, { winners: [ana], losers: [f[i % 3]!] });
    const boosted = await rating(ana);
    assert.ok(boosted.rating > honest.rating && boosted.games === honest.games + 12, 'the made-up wins lifted Ana');

    // what the deletion would touch: Ana also plays in Real Club; the made-up ones only here
    const impact = await boss.client.get(`/admin/spaces/${fake.id}/players`);
    expectStatus(impact, 200);
    const anaRow = impact.json.players.find((p: any) => p.playerId === ana);
    assert.equal(anaRow.gamesHere, 12);
    assert.equal(anaRow.gamesElsewhere, 4);
    assert.deepEqual(anaRow.otherClubs.map((x: any) => x.name), ['Real Club']);
    assert.equal(anaRow.hasContact, true);
    for (const id of f) {
      const r = impact.json.players.find((p: any) => p.playerId === id);
      assert.equal(r.gamesElsewhere, 0);
      assert.deepEqual(r.otherClubs, []);
    }

    // 🗑 deleted, the made-up players with it: Ana back to what Real Club alone gives
    expectStatus(await boss.client.post(`/admin/spaces/${fake.id}/delete`, { deletePlayers: f }), 400, 'a reason is needed');
    expectStatus(await olive.client.post(`/admin/spaces/${fake.id}/delete`, { reason: 'x', deletePlayers: f }), 403, 'not a super manager');
    const del = await boss.client.post(`/admin/spaces/${fake.id}/delete`, { reason: 'Made-up players to lift Ana', deletePlayers: f });
    expectStatus(del, 200);
    assert.equal(del.json.playersGraveyarded, 3);
    assert.deepEqual(await rating(ana), honest);
    for (const id of f) assert.deepEqual(await rating(id), { rating: 400, games: 0 });
    await assertRatingsReplay(h, 'deleted');
    const gone = (await boss.client.get('/admin/spaces?deleted=only')).json.spaces.find((s: any) => s.id === fake.id);
    assert.equal(gone.deletedReason, 'Made-up players to lift Ana');
    assert.equal(gone.graveyardCount, 3);
    assert.deepEqual((await boss.client.get(`/admin/spaces/${fake.id}/graveyard`)).json.players.map((p: any) => p.name), ['Fake 1', 'Fake 2', 'Fake 3']);
    const everyone = (await boss.client.get('/admin/players')).json.players.map((p: any) => p.name);
    assert.ok(everyone.includes('Ana') && !everyone.some((n: string) => n.startsWith('Fake')), 'the Graveyard is out of 👥 Every player');

    // ↺ restored: the Club, its players and their games' weight back
    const back = await boss.client.post(`/admin/spaces/${fake.id}/restore`, {});
    expectStatus(back, 200);
    assert.equal(back.json.playersRestored, 3);
    assert.deepEqual(await rating(ana), boosted);
    await assertRatingsReplay(h, 'restored');

    // deleted again, then removed for good: the made-up players with nothing left go too
    expectStatus(await boss.client.post(`/admin/spaces/${fake.id}/delete`, { reason: 'For good', deletePlayers: f }), 200);
    expectStatus(await boss.client.post(`/admin/spaces/${real.id}/purge`, {}), 409, 'only a deleted Club');
    const purged = await boss.client.post(`/admin/spaces/${fake.id}/purge`, {});
    expectStatus(purged, 200);
    assert.equal(purged.json.purged, 'gone');
    for (const id of f) assert.equal(await h.db.prepare('SELECT 1 AS x FROM players WHERE id = ?1').bind(id).first(), null, 'a made-up player removed for good');
    assert.ok(await h.db.prepare('SELECT 1 AS x FROM players WHERE id = ?1').bind(ana).first(), 'Ana stays');
    assert.deepEqual(await rating(ana), honest);
    await assertRatingsReplay(h, 'purged');
  });

  it('a player sent to the 🪦 Graveyard who also played elsewhere: off that roster, those games out of the ratings - back on a restore', async () => {
    const boss = await siteManagerPerson(h, 'boss@example.com', 'The Boss');
    const olive = await person(h, undefined, 'Olive Owner');
    const real = await createSpace(olive.client, 'Real Club');
    const ana = await addPlayer(olive.client, real.id, 'Ana');
    const bo = await addPlayer(olive.client, real.id, 'Bo');
    for (let i = 0; i < 3; i++) await recordOk(olive.client, real.id, { winners: [ana], losers: [bo] });
    const other = await createSpace(olive.client, 'Other Club');
    expectStatus(await olive.client.post(`/spaces/${other.id}/players`, { name: 'Ana', playerId: ana }), 200);
    const bob = await rating(bo);
    expectStatus(await boss.client.post(`/admin/spaces/${other.id}/delete`, { reason: 'Test', deletePlayers: [ana] }), 200);
    const roster = (await olive.client.get(`/spaces/${real.id}/players`)).json.players;
    assert.ok(!roster.some((p: any) => p.playerId === ana), 'Ana is off Real Club');
    assert.deepEqual(await rating(bo), { rating: 400, games: 0 }, "Bo's games were all against Ana: out");
    await assertRatingsReplay(h, 'graveyard');
    expectStatus(await boss.client.post(`/admin/spaces/${other.id}/restore`, {}), 200);
    assert.ok((await olive.client.get(`/spaces/${real.id}/players`)).json.players.some((p: any) => p.playerId === ana), 'Ana back on Real Club');
    assert.deepEqual(await rating(bo), bob);
    await assertRatingsReplay(h, 'restored');
  });

  it('🚩 flags a Club that looks made up: no contacts, a burst of games, one winner, nobody from elsewhere, new and busy', async () => {
    const boss = await siteManagerPerson(h, 'boss@example.com', 'The Boss');
    const xavier = await person(h, undefined, 'Xavier Cheat');
    // (2026-12-09, the signed-in night test: 'isolated' only once there are 3 live Clubs - two others here; 'burst' above
    // 40 games in one hour per table - 41 on Xavier's one board, after the Club was made)
    await createSpace(boss.client, 'Other Club 1');
    await createSpace(boss.client, 'Other Club 2');
    const fake = await createSpace(xavier.client, 'Burst Club');
    // (made now - 'new and busy': test/space-helpers.ts CLUBS_BEGAN_EARLIER_MS)
    await h.db.prepare('UPDATE spaces SET created_at = ?2 WHERE id = ?1').bind(fake.id, h.now).run();
    const ids = [];
    for (const n of ['A', 'B', 'C', 'D']) ids.push(await addPlayer(xavier.client, fake.id, n));
    h.advance(3 * 3_600_000);
    const base = Date.UTC(2026, 11, 6, 13, 0, 0);
    for (let i = 0; i < 41; i++) await recordOk(xavier.client, fake.id, { winners: [ids[0]!], losers: [ids[1 + (i % 3)]!], ts: new Date(base + i * 60_000).toISOString() });
    const row = (await boss.client.get('/admin/spaces?deleted=none')).json.spaces.find((s: any) => s.id === fake.id);
    assert.deepEqual([...row.flags].sort(), ['burst', 'isolated', 'new_busy', 'no_contacts', 'one_winner']);
  });

  it('only super managers', async () => {
    const olive = await person(h, undefined, 'Olive Owner');
    const club = await createSpace(olive.client, 'Mine');
    for (const [method, path] of [
      ['GET', `/admin/spaces/${club.id}/players`],
      ['GET', `/admin/spaces/${club.id}/graveyard`],
      ['POST', `/admin/spaces/${club.id}/ratings`],
      ['POST', `/admin/spaces/${club.id}/delete`],
      ['POST', `/admin/spaces/${club.id}/purge`],
    ] as const) {
      const r = method === 'GET' ? await olive.client.get(path) : await olive.client.post(path, {});
      expectStatus(r, 403, `${method} ${path}`);
    }
  });
});
