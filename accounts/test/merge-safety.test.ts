// 🔀 Safe player merges (2026-12-09, the signed-in night test: a manager, "Raf", merged the owner's player Sam into his
// own, kept Sam's wins, and the Activity said only "Raf merged two players into one"). The owner's rules, one block each:
//   1. only the owner of every Club involved (a deleted one waiting for its purge too), or a super manager, merges;
//   2. never from or into a player linked to an account or to a member's scoreboard name, short of a super manager;
//   3. players_merged in the Activity of every live Club either player is on, with both names and both game counts;
//   4. a journal, and ↺ Un-merge for 30 days (the owner of every Club the kept player is on, or a super manager): every
//      game back on the right player, rosters and contact details as they were, ratings as before the merge;
//   5. the merge form's facts: both players' games, rating and Clubs as GET /players/:id answers the caller;
//   6. "merged from Sam by Raf" on the kept player for 30 days;
// and the scoreboards' side of "one merge must hold everywhere" (B1): the roster's aliases and removed names, and a name
// merged away never made again (409 merged_name).
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Harness } from './helpers.ts';
import { addPlayer, assertRatingsReplay, clubWorld, recordOk, type ClubWorld } from './club-helpers.ts';
import { createSpace, expectStatus, person, spaceHarness } from './space-helpers.ts';
import { cleanupSpaces } from '../src/space-store.ts';
import { findMerge, mergePlayers, undoMerge } from '../src/club-store.ts';

let h: Harness;
beforeEach(() => {
  h = spaceHarness();
});
afterEach(() => {
  h.close();
});

const DAY = 24 * 60 * 60 * 1000;

/** Every game's players and moves, every stored rating (what a merge and its undo must give back). */
async function ratingsWorld(): Promise<{ moves: unknown[]; ratings: unknown[] }> {
  const moves = (await h.db.prepare('SELECT game_id, player_id, won, counted, rating_before, rating_after, games_before, delta FROM game_players ORDER BY game_id, player_id').all()).results;
  const ratings = (await h.db.prepare('SELECT player_id, rating, games FROM player_ratings ORDER BY player_id').all()).results;
  return { moves: moves.map((r) => ({ ...r })), ratings: ratings.map((r) => ({ ...r })) };
}
async function rosterRows(spaceId: string): Promise<Array<{ player_id: string; name: string; active: number }>> {
  const { results } = await h.db.prepare('SELECT player_id, name, active FROM club_players WHERE space_id = ?1 ORDER BY player_id').bind(spaceId).all<{ player_id: string; name: string; active: number }>();
  return results.map((r) => ({ ...r }));
}
/** A merge made `ms` earlier than it was (the clock can't move 30 days: the sessions wouldn't last). */
const backdate = async (mergeId: string, ms: number) => {
  await h.db.prepare('UPDATE player_merges SET merged_at = merged_at - ?2 WHERE id = ?1').bind(mergeId, ms).run();
};
const gamesOf = async (playerId: string) => (await h.db.prepare('SELECT game_id FROM game_players WHERE player_id = ?1 ORDER BY game_id').bind(playerId).all<{ game_id: string }>()).results.map((r) => r.game_id);
const merge = (by: ClubWorld['owner'], fromPlayerId: string, intoPlayerId: string) => by.client.post('/players/merge', { fromPlayerId, intoPlayerId });
const undo = (by: ClubWorld['owner'], mergeId: string, body: unknown = {}) => by.client.post(`/players/merge/${mergeId}/undo`, body);
const rosterOf = async (by: ClubWorld['owner'], spaceId: string) => {
  const r = await by.client.get(`/spaces/${spaceId}/players?inactive=1`);
  expectStatus(r, 200, 'roster');
  return r.json;
};

/** Joe's (the world's Club): Sam beat Bo twice, Raf beat Cy three times - never in one game. */
async function samAndRaf(w: ClubWorld) {
  const sam = await addPlayer(w.owner.client, w.spaceId, 'Sam', { email: 'sam@example.com', phone: '+1 514 555 0199' });
  const raf = await addPlayer(w.owner.client, w.spaceId, 'Raf');
  const bo = await addPlayer(w.owner.client, w.spaceId, 'Bo');
  const cy = await addPlayer(w.owner.client, w.spaceId, 'Cy');
  for (let i = 0; i < 2; i++) await recordOk(w.owner.client, w.spaceId, { winners: [sam], losers: [bo], ...(i === 0 ? { mvpId: sam } : {}) });
  for (let i = 0; i < 3; i++) await recordOk(w.owner.client, w.spaceId, { winners: [raf], losers: [cy] });
  return { sam, raf, bo, cy };
}

describe('1. who may merge: the owner of every Club involved, or a super manager', () => {
  it('a manager gets 403 owner_only ("Ask the owner"); the owner of only some of the Clubs too - a deleted one waiting for its purge counts', async () => {
    const w = await clubWorld(h);
    const { sam, raf } = await samAndRaf(w);
    const asManager = await merge(w.manager, sam, raf);
    expectStatus(asManager, 403, 'a manager of their only Club');
    assert.equal(asManager.json.error, 'owner_only');
    assert.match(asManager.json.message, /ask the owner/);

    // Sam also plays at the bar (Joe's owner only manages it): the owner of Joe's isn't the owner of every Club
    expectStatus(await w.owner.client.post(`/spaces/${w.barId}/players`, { name: 'Sammy', playerId: sam }), 200);
    const notAll = await merge(w.owner, sam, raf);
    expectStatus(notAll, 403, 'not the owner of the bar');
    assert.equal(notAll.json.error, 'owner_only');
    // (the other way round too)
    assert.equal((await merge(w.owner, raf, sam)).json.error, 'owner_only');

    // Dee also played in Eve's Club, deleted since and waiting for its purge: it can come back, so it counts
    const dan = await addPlayer(w.owner.client, w.spaceId, 'Dan');
    const dee = await addPlayer(w.owner.client, w.spaceId, 'Dee');
    const eve = await person(h, undefined, 'Eve Elsewhere');
    const evesClub = await createSpace(eve.client, "Eve's");
    expectStatus(await w.admin.client.post(`/spaces/${evesClub.id}/players`, { name: 'Dee', playerId: dee }), 200);
    expectStatus(await eve.client.post(`/spaces/${evesClub.id}/delete`, {}), 200);
    assert.equal((await merge(w.owner, dan, dee)).json.error, 'owner_only', "Eve's deleted Club still counts");

    // nothing moved
    assert.equal((await gamesOf(sam)).length, 2);
    assert.equal(await h.db.prepare('SELECT COUNT(*) AS n FROM player_merges').first<{ n: number }>().then((r) => r?.n), 0);

    // a super manager may (as one: viaSiteManager in the trail)
    const bySuper = await merge(w.admin, sam, raf);
    expectStatus(bySuper, 200, 'a super manager');
    const via = await h.db.prepare("SELECT DISTINCT via_site_manager AS v FROM space_events WHERE type = 'players_merged'").all<{ v: number }>();
    assert.deepEqual(via.results.map((r) => r.v), [1]);
    await assertRatingsReplay(h, 'merged by a super manager');
  });

  it('the owner of every Club of both merges (as the owner: not via a super manager)', async () => {
    const w = await clubWorld(h);
    const { sam, raf } = await samAndRaf(w);
    const r = await merge(w.owner, sam, raf);
    expectStatus(r, 200);
    assert.equal(r.json.player.playerId, raf);
    assert.equal(r.json.player.ratingGames, 5);
    assert.match(r.json.mergeId, /^[0-9a-f-]{36}$/);
    const ev = await h.db.prepare("SELECT via_site_manager, actor_user_id FROM space_events WHERE type = 'players_merged'").first<any>();
    assert.deepEqual({ ...ev }, { via_site_manager: 0, actor_user_id: w.owner.user.id });
    await assertRatingsReplay(h, 'merged by the owner');
  });
});

describe("2. never a linked player, short of a super manager", () => {
  it('a player linked to an account: 403 player_linked, either way round; a super manager may', async () => {
    const w = await clubWorld(h);
    // Pat's account links itself to the roster's Pat (its confirmed address - from the account's side)
    const pat = await addPlayer(w.owner.client, w.spaceId, 'Pat', { email: w.player.user.email });
    expectStatus(await w.player.client.get('/players/me'), 200);
    assert.equal((await h.db.prepare('SELECT user_id FROM players WHERE id = ?1').bind(pat).first<{ user_id: string }>())?.user_id, w.player.user.id);
    const dup = await addPlayer(w.owner.client, w.spaceId, 'Pat twice');
    for (const [from, into] of [[dup, pat], [pat, dup]] as const) {
      const r = await merge(w.owner, from, into);
      expectStatus(r, 403, 'linked');
      assert.equal(r.json.error, 'player_linked');
    }
    expectStatus(await merge(w.admin, dup, pat), 200, 'a super manager');
  });

  it("a player whose roster name is a member's scoreboard name (space_player_links, any case): 403 player_linked; a super manager may", async () => {
    const w = await clubWorld(h);
    const manny = await addPlayer(w.owner.client, w.spaceId, 'Manny');
    const dup = await addPlayer(w.owner.client, w.spaceId, 'Manny M');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.manager.user.id}/player`, { playerName: 'MANNY' }), 200);
    const r = await merge(w.owner, dup, manny);
    expectStatus(r, 403);
    assert.equal(r.json.error, 'player_linked');
    expectStatus(await merge(w.admin, dup, manny), 200, 'a super manager');
  });
});

describe('3. players_merged in the Activity of every Club either player is on', () => {
  it('one event per live Club, "merge:<id>" only in the row; the trail says both names (each Club\'s own) and both game counts', async () => {
    const w = await clubWorld(h);
    const { sam, raf } = await samAndRaf(w);
    expectStatus(await w.owner.client.post(`/spaces/${w.barId}/players`, { name: 'Sammy', playerId: sam }), 200);
    // and a Club of Sam's deleted before the merge: no line there
    const eve = await person(h, undefined, 'Eve Elsewhere');
    const evesClub = await createSpace(eve.client, "Eve's");
    expectStatus(await w.admin.client.post(`/spaces/${evesClub.id}/players`, { name: 'S', playerId: sam }), 200);
    expectStatus(await eve.client.post(`/spaces/${evesClub.id}/delete`, {}), 200);
    const r = await merge(w.admin, sam, raf);
    expectStatus(r, 200);
    const id = r.json.mergeId as string;
    const { results: rows } = await h.db.prepare("SELECT space_id, detail, target_player_id FROM space_events WHERE type = 'players_merged' ORDER BY space_id").all<any>();
    assert.deepEqual(rows.map((e: any) => ({ ...e })), [w.spaceId, w.barId].sort().map((space_id) => ({ space_id, detail: `merge:${id}`, target_player_id: raf })));
    // (Joe's owner reads Joe's trail; the bar's owner the bar's: each Club's own names - Raf wasn't on the bar's roster)
    const joes = (await w.owner.client.get(`/spaces/${w.spaceId}/events`)).json.events.find((e: any) => e.type === 'players_merged');
    assert.deepEqual(joes.info, { mergeId: id, fromName: 'Sam', intoName: 'Raf', fromGames: 2, intoGames: 3, undoneAt: null, playerName: 'Raf' });
    const bars = (await w.barOwner.client.get(`/spaces/${w.barId}/events`)).json.events.find((e: any) => e.type === 'players_merged');
    // (playerName: the kept player as the Bar's roster calls him now - Sam's place there, "Sammy", became his)
    assert.deepEqual(bars.info, { mergeId: id, fromName: 'Sammy', intoName: 'Raf', fromGames: 2, intoGames: 3, undoneAt: null, playerName: 'Sammy' });
    // /admin's trail of every Club sees both
    const all = (await w.admin.client.get('/admin/events')).json.events.filter((e: any) => e.type === 'players_merged');
    assert.equal(all.length, 2);
    assert.ok(all.every((e: any) => e.info && e.info.mergeId === id));
  });
});

describe('4. the journal and ↺ Un-merge (30 days)', () => {
  it("puts every game, MVP mark, roster place and contact detail back: the ratings are exactly what they were before the merge", async () => {
    const w = await clubWorld(h);
    const { sam, raf } = await samAndRaf(w);
    const before = await ratingsWorld();
    const rosterBefore = await rosterRows(w.spaceId);
    const samGames = await gamesOf(sam);
    const r = await merge(w.owner, sam, raf);
    expectStatus(r, 200);
    const id = r.json.mergeId as string;
    // the journal: what moved
    const j = await h.db.prepare('SELECT * FROM player_merges WHERE id = ?1').bind(id).first<any>();
    assert.deepEqual(JSON.parse(j.game_ids).sort(), samGames);
    assert.equal(JSON.parse(j.mvp_game_ids).length, 1);
    assert.deepEqual([j.from_email, j.from_phone, j.into_email, j.merged_by], ['sam@example.com', '+15145550199', null, w.owner.user.id]);
    assert.deepEqual(await gamesOf(sam), []);
    assert.equal((await h.db.prepare('SELECT email_norm FROM players WHERE id = ?1').bind(raf).first<any>()).email_norm, 'sam@example.com', 'the contact details Raf lacked moved over');
    assert.notDeepEqual(await ratingsWorld(), before);

    const u = await undo(w.owner, id);
    expectStatus(u, 200, 'undo');
    assert.equal(u.json.from.playerId, sam);
    assert.equal(u.json.into.playerId, raf);
    assert.equal(u.json.ratingsPending, false);
    assert.deepEqual(await gamesOf(sam), samGames);
    assert.deepEqual(await rosterRows(w.spaceId), rosterBefore);
    assert.deepEqual(await ratingsWorld(), before, 'the ratings after the merge and its undo are the ones before the merge');
    const players = await h.db.prepare('SELECT id, merged_into, email_norm, phone_norm FROM players WHERE id IN (?1, ?2) ORDER BY id = ?1 DESC').bind(sam, raf).all<any>();
    assert.deepEqual(players.results.map((p: any) => ({ ...p })), [
      { id: sam, merged_into: null, email_norm: 'sam@example.com', phone_norm: '+15145550199' },
      { id: raf, merged_into: null, email_norm: null, phone_norm: null },
    ]);
    assert.equal((await h.db.prepare('SELECT COUNT(*) AS n FROM games WHERE mvp_player_id = ?1').bind(sam).first<any>()).n, 1, 'the MVP mark back');
    // Sam's own id is Sam again; the journal says undone; the trail says so too
    assert.equal((await w.owner.client.get(`/players/${sam}`)).json.player.playerId, sam);
    assert.equal((await h.db.prepare('SELECT undone_by FROM player_merges WHERE id = ?1').bind(id).first<any>()).undone_by, w.owner.user.id);
    const evs = (await w.owner.client.get(`/spaces/${w.spaceId}/events`)).json.events;
    const back = evs.find((e: any) => e.type === 'players_unmerged');
    assert.equal(back.detail, `merge:${id}`);
    assert.equal(back.targetPlayerId, sam);
    assert.deepEqual({ ...back.info, playerName: undefined }, { mergeId: id, fromName: 'Sam', intoName: 'Raf', fromGames: 2, intoGames: 3, undoneAt: h.now, playerName: undefined });
    assert.equal(evs.find((e: any) => e.type === 'players_merged').info.undoneAt, h.now);
    await assertRatingsReplay(h, 'undone');
  });

  it('games recorded on the kept player since stay theirs; an active player now under the old name: the old player comes back inactive', async () => {
    const w = await clubWorld(h);
    const { sam, raf, bo, cy } = await samAndRaf(w);
    const r = await merge(w.owner, sam, raf);
    const later = await recordOk(w.owner.client, w.spaceId, { winners: [raf], losers: [bo] });
    // Sam's name came free and Cy has it now (a rename onto a name merged away this month is refused since finding
    // A13 - the roster row set as an older rename, or a 31-day-old one, would have left it)
    await h.db.prepare("UPDATE club_players SET name = 'Sam', name_key = 'sam' WHERE space_id = ?1 AND player_id = ?2").bind(w.spaceId, cy).run();
    expectStatus(await undo(w.owner, r.json.mergeId), 200);
    assert.ok((await gamesOf(raf)).includes(later.id), "the game played after the merge stays Raf's");
    assert.ok(!(await gamesOf(sam)).includes(later.id));
    assert.equal((await gamesOf(sam)).length, 2);
    const rows = await rosterRows(w.spaceId);
    assert.deepEqual(rows.find((x) => x.player_id === sam), { player_id: sam, name: 'Sam', active: 0 });
    assert.deepEqual(rows.find((x) => x.player_id === cy), { player_id: cy, name: 'Sam', active: 1 });
    await assertRatingsReplay(h, 'undone with a game since');
  });

  it("a roster place the merge woke up goes back to sleep; one the merge made goes again - unless changed since", async () => {
    const w = await clubWorld(h);
    const { sam, raf } = await samAndRaf(w);
    // Raf was taken off Joe's roster; Sam also plays at a Club of Joe's owner where Raf never did
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${raf}/update`, { active: false }), 200);
    const second = await createSpace(w.owner.client, 'Second');
    expectStatus(await w.owner.client.post(`/spaces/${second.id}/players`, { name: 'Sam S', playerId: sam }), 200);
    const third = await createSpace(w.owner.client, 'Third');
    expectStatus(await w.owner.client.post(`/spaces/${third.id}/players`, { name: 'Sam T', playerId: sam }), 200);
    const r = await merge(w.owner, sam, raf);
    expectStatus(r, 200);
    // (the merge: Raf active under Sam's name at Joe's, on Second's and Third's rosters as Sam S / Sam T)
    assert.deepEqual((await rosterRows(w.spaceId)).find((x) => x.player_id === raf), { player_id: raf, name: 'Sam', active: 1 });
    // at Third, someone renames him since: that place stays his
    h.advance(1000);
    expectStatus(await w.owner.client.post(`/spaces/${third.id}/players/${raf}/update`, { name: 'Raf at Third' }), 200);
    expectStatus(await undo(w.owner, r.json.mergeId), 200);
    const joes = await rosterRows(w.spaceId);
    assert.deepEqual(joes.find((x) => x.player_id === raf), { player_id: raf, name: 'Raf', active: 0 }, "Raf's place at Joe's as it was");
    assert.deepEqual(joes.find((x) => x.player_id === sam), { player_id: sam, name: 'Sam', active: 1 });
    assert.deepEqual(await rosterRows(second.id), [{ player_id: sam, name: 'Sam S', active: 1 }], 'the place the merge made at Second goes');
    const thirds = await rosterRows(third.id);
    assert.deepEqual(thirds.find((x) => x.player_id === raf), { player_id: raf, name: 'Raf at Third', active: 1 }, 'changed since: kept');
    assert.deepEqual(thirds.find((x) => x.player_id === sam), { player_id: sam, name: 'Sam T', active: 1 });
  });

  it('the account link and the contact details the merge copied go back while the kept player still has them (a super manager)', async () => {
    const w = await clubWorld(h);
    const pat = await addPlayer(w.owner.client, w.spaceId, 'Pat', { email: w.player.user.email });
    expectStatus(await w.player.client.get('/players/me'), 200);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${pat}/update`, { phone: '+1 514 555 0123' }), 200);
    const raf = await addPlayer(w.owner.client, w.spaceId, 'Raf');
    const r = await merge(w.admin, pat, raf);
    expectStatus(r, 200);
    assert.equal((await w.player.client.get('/players/me')).json.player.playerId, raf, "Pat's account follows the merge");
    // the copied phone changed since: Raf keeps his new one, Pat goes without; the address and the account go back
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${raf}/update`, { phone: '+1 514 555 0999' }), 200);
    expectStatus(await undo(w.admin, r.json.mergeId), 200);
    const rows = await h.db.prepare('SELECT id, user_id, email_norm, phone_norm FROM players WHERE id IN (?1, ?2) ORDER BY id = ?1 DESC').bind(pat, raf).all<any>();
    assert.deepEqual(rows.results.map((p: any) => ({ ...p })), [
      { id: pat, user_id: w.player.user.id, email_norm: w.player.user.email, phone_norm: null },
      { id: raf, user_id: null, email_norm: null, phone_norm: '+15145550999' },
    ]);
    assert.equal((await w.player.client.get('/players/me')).json.player.playerId, pat);
  });

  it('who may, and the refusals: a manager 403, someone who sees neither 404, twice 409, after a second merge 409 (un-merge that one first), after 30 days 409 then gone', async () => {
    const w = await clubWorld(h);
    const { sam, raf } = await samAndRaf(w);
    const kim = await addPlayer(w.owner.client, w.spaceId, 'Kim');
    const first = (await merge(w.owner, sam, raf)).json.mergeId as string;
    const asManager = await undo(w.manager, first);
    expectStatus(asManager, 403);
    assert.equal(asManager.json.error, 'owner_only');
    expectStatus(await undo(w.outsider, first), 404, 'an outsider');
    expectStatus(await undo(w.barOwner, first), 404, 'the owner of another Club');
    expectStatus(await undo(w.owner, '00000000-0000-4000-8000-000000000000'), 404, 'no such merge');
    expectStatus(await undo(w.owner, first, { force: true }), 400, 'unexpected fields');
    // Raf merged into Kim since: un-merge that one first
    const second = (await merge(w.owner, raf, kim)).json.mergeId as string;
    const chained = await undo(w.owner, first);
    expectStatus(chained, 409);
    assert.equal(chained.json.reason, 'merged_again');
    expectStatus(await undo(w.owner, second), 200);
    expectStatus(await undo(w.owner, first), 200);
    const twice = await undo(w.owner, first);
    expectStatus(twice, 409);
    assert.equal(twice.json.reason, 'undone');
    await assertRatingsReplay(h, 'both undone');
    // a super manager may undo the owner's merge; 30 days on, nobody
    const third = (await merge(w.owner, sam, raf)).json.mergeId as string;
    await backdate(third, 30 * DAY + 1);
    const old = await undo(w.admin, third);
    expectStatus(old, 409);
    assert.equal(old.json.reason, 'expired');
    // the nightly clean-up deletes the journal past its 30 days (the aliases stay - B1)
    await cleanupSpaces(h.db, h.now);
    assert.deepEqual((await h.db.prepare('SELECT id FROM player_merges ORDER BY id').all<any>()).results.map((r: any) => r.id), [first, second].sort(), 'only the old one');
    expectStatus(await undo(w.admin, third), 404, 'its journal gone');
    assert.equal((await h.db.prepare('SELECT COUNT(*) AS n FROM player_aliases WHERE merge_id = ?1').bind(third).first<any>()).n, 1);
  });

  it("a super manager un-merges the owner's merge; a journal never holds up the 🪦 Graveyard's purge", async () => {
    const w = await clubWorld(h);
    const olive = w.owner;
    const club = await createSpace(olive.client, 'Short-lived');
    const a = await addPlayer(olive.client, club.id, 'A');
    const b = await addPlayer(olive.client, club.id, 'B');
    const c = await addPlayer(olive.client, club.id, 'C');
    await recordOk(olive.client, club.id, { winners: [a], losers: [c] });
    await recordOk(olive.client, club.id, { winners: [b], losers: [c] });
    const id = (await merge(olive, a, b)).json.mergeId as string;
    const u = await undo(w.admin, id);
    expectStatus(u, 200);
    assert.equal((await h.db.prepare("SELECT via_site_manager FROM space_events WHERE type = 'players_unmerged'").first<any>()).via_site_manager, 1);
    // the Club deleted with all three sent to the Graveyard, then removed for good: the players go, their journal with them
    expectStatus(await w.admin.client.post(`/admin/spaces/${club.id}/delete`, { reason: 'Test Club', deletePlayers: [a, b, c] }), 200);
    expectStatus(await w.admin.client.post(`/admin/spaces/${club.id}/purge`, {}), 200);
    assert.equal((await h.db.prepare('SELECT COUNT(*) AS n FROM players WHERE id IN (?1, ?2, ?3)').bind(a, b, c).first<any>()).n, 0);
    assert.equal((await h.db.prepare('SELECT COUNT(*) AS n FROM player_merges').first<any>()).n, 0);
  });
});

describe("5. the merge form's facts", () => {
  it("GET /players/:id answers the owner both players' games, rating and Clubs", async () => {
    const w = await clubWorld(h);
    const { sam, raf } = await samAndRaf(w);
    const s = (await w.owner.client.get(`/players/${sam}`)).json.player;
    const r = (await w.owner.client.get(`/players/${raf}`)).json.player;
    assert.deepEqual([s.ratingGames, r.ratingGames], [2, 3]);
    assert.ok(s.rating > 400 && r.rating > 400);
    assert.deepEqual([s.clubs.map((x: any) => x.name), r.clubs.map((x: any) => x.name)], [["Tuesday 8-Ball at Joe's"], ["Tuesday 8-Ball at Joe's"]]);
  });
});

describe('6. "merged from Sam by Raf" on the kept player, for 30 days', () => {
  it("the roster's mergedFrom for the Club's admins (canUndo for the owner of all the kept player's Clubs), none for players; gone once undone or 30 days on", async () => {
    const w = await clubWorld(h);
    const { sam, raf } = await samAndRaf(w);
    const id = (await merge(w.owner, sam, raf)).json.mergeId as string;
    const asOwner = (await rosterOf(w.owner, w.spaceId)).players.find((p: any) => p.playerId === raf);
    assert.deepEqual(asOwner.mergedFrom, [{ mergeId: id, name: 'Sam', by: 'Olive Owner', at: h.now, canUndo: true }]);
    const asManager = (await rosterOf(w.manager, w.spaceId)).players.find((p: any) => p.playerId === raf);
    assert.deepEqual(asManager.mergedFrom, [{ mergeId: id, name: 'Sam', by: 'Olive Owner', at: h.now, canUndo: false }]);
    assert.deepEqual((await rosterOf(w.manager, w.spaceId)).players.find((p: any) => p.playerId !== raf).mergedFrom, []);
    const asPlayer = (await rosterOf(w.player, w.spaceId)).players.find((p: any) => p.playerId === raf);
    assert.equal(asPlayer.mergedFrom, undefined);
    assert.equal(asPlayer.contact, undefined);
    expectStatus(await undo(w.owner, id), 200);
    assert.deepEqual((await rosterOf(w.owner, w.spaceId)).players.find((p: any) => p.playerId === raf).mergedFrom, []);
    // merged again, then 30 days on
    await backdate((await merge(w.owner, sam, raf)).json.mergeId, 30 * DAY + 1);
    assert.deepEqual((await rosterOf(w.owner, w.spaceId)).players.find((p: any) => p.playerId === raf).mergedFrom, []);
  });
});

describe('🔀 one merge holds everywhere: the scoreboards told (B1)', () => {
  it("the roster's aliases (every member, the chain followed, no time limit, gone with an un-merge) and removed names", async () => {
    const w = await clubWorld(h);
    const { sam, raf } = await samAndRaf(w);
    const kim = await addPlayer(w.owner.client, w.spaceId, 'Kim');
    const ted = await addPlayer(w.owner.client, w.spaceId, 'Ted');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${ted}/update`, { active: false }), 200);
    const before = await rosterOf(w.player, w.spaceId);
    assert.deepEqual(before.aliases, []);
    assert.deepEqual(before.removed, [{ name: 'Ted', playerId: ted, at: h.now }]);
    const first = (await merge(w.owner, sam, raf)).json.mergeId as string;
    const mergedAt = h.now;
    h.advance(60_000);
    // the player role reads them too (they're only this Club's names)
    assert.deepEqual((await rosterOf(w.player, w.spaceId)).aliases, [{ name: 'Sam', playerId: sam, intoPlayerId: raf, intoName: 'Raf', at: mergedAt }]);
    // Raf merged into Kim: both names lead to Kim
    const second = (await merge(w.owner, raf, kim)).json.mergeId as string;
    const chain = (await rosterOf(w.player, w.spaceId)).aliases;
    assert.deepEqual(chain.map((a: any) => [a.name, a.playerId, a.intoPlayerId, a.intoName]), [['Raf', raf, kim, 'Kim'], ['Sam', sam, kim, 'Kim']]);
    // an un-merge takes its alias away: Sam leads to Raf again
    expectStatus(await undo(w.owner, second), 200);
    assert.deepEqual((await rosterOf(w.player, w.spaceId)).aliases, [{ name: 'Sam', playerId: sam, intoPlayerId: raf, intoName: 'Raf', at: mergedAt }]);
    // months later, the journal long gone: still there (a scoreboard can come back after a long while)
    await backdate(first, 120 * DAY);
    await cleanupSpaces(h.db, h.now);
    assert.equal((await h.db.prepare('SELECT COUNT(*) AS n FROM player_merges WHERE id = ?1').bind(first).first<any>()).n, 0);
    assert.deepEqual((await rosterOf(w.player, w.spaceId)).aliases.map((a: any) => a.name), ['Sam']);
  });

  it('a name merged away here is never made again: 409 merged_name with the player it is now', async () => {
    const w = await clubWorld(h);
    const { sam, raf } = await samAndRaf(w);
    expectStatus(await merge(w.owner, sam, raf), 200);
    for (const name of ['Sam', 'SAM', ' sam ']) {
      const r = await w.owner.client.post(`/spaces/${w.spaceId}/players`, { name });
      expectStatus(r, 409, name);
      assert.equal(r.json.error, 'merged_name');
      assert.equal(r.json.field, 'name');
      assert.deepEqual(r.json.player, { playerId: raf, name: 'Raf' });
    }
    // (a 🎱 game starter's board, adding a name to play, is told the same)
    await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/role`, { role: 'starter' });
    assert.equal((await w.player.client.post(`/spaces/${w.spaceId}/players`, { name: 'Sam' })).json.error, 'merged_name');
    // and nothing new was made
    assert.equal((await h.db.prepare("SELECT COUNT(*) AS n FROM club_players WHERE space_id = ?1 AND name_key = 'sam'").bind(w.spaceId).first<any>()).n, 0);
  });
});

describe('the writes check again in their own transaction (a role or a player changing between the check and the write)', () => {
  it("a merge by someone who doesn't own every Club, or of a player linked since, writes nothing; an un-merge by a manager, or twice at once, too", async () => {
    const w = await clubWorld(h);
    const { sam, raf } = await samAndRaf(w);
    const before = await ratingsWorld();
    const manny = { userId: w.manager.user.id, siteManager: false };
    const olive = { userId: w.owner.user.id, siteManager: false };
    assert.deepEqual(await mergePlayers(h.db, { from: sam, into: raf, actor: manny, now: h.now }), { outcome: 'gone', id: null });
    // (linked since the route looked: the owner's merge refused in the same statement)
    await h.db.prepare('UPDATE players SET user_id = ?2 WHERE id = ?1').bind(raf, w.player.user.id).run();
    assert.deepEqual(await mergePlayers(h.db, { from: sam, into: raf, actor: olive, now: h.now }), { outcome: 'gone', id: null });
    await h.db.prepare('UPDATE players SET user_id = NULL WHERE id = ?1').bind(raf).run();
    assert.deepEqual(await ratingsWorld(), before, 'nothing moved');
    assert.equal((await h.db.prepare('SELECT COUNT(*) AS n FROM player_merges').first<any>()).n, 0, 'no journal either');

    const done = await mergePlayers(h.db, { from: sam, into: raf, actor: olive, now: h.now });
    assert.equal(done.outcome, 'merged');
    const m = (await findMerge(h.db, done.id!))!;
    assert.equal(await undoMerge(h.db, { merge: m, actor: manny, now: h.now }), 'changed', 'a manager: not the owner');
    assert.equal((await gamesOf(sam)).length, 0, 'nothing moved back');
    // two at once: one puts it back, the other writes nothing
    const both = await Promise.all([undoMerge(h.db, { merge: m, actor: olive, now: h.now }), undoMerge(h.db, { merge: m, actor: olive, now: h.now + 1 })]);
    assert.deepEqual(both.sort(), ['changed', 'undone']);
    assert.equal((await gamesOf(sam)).length, 2);
  });
});

describe('a place waiting for the player\'s Accept (A6) through a merge and its undo', () => {
  it('stays waiting on the kept player - the merge accepts nothing - and comes back waiting on the old one', async () => {
    const w = await clubWorld(h);
    const { sam, raf } = await samAndRaf(w);
    // (another owner's Club asked for Sam: a waiting place, as POST /spaces/:id/players makes one for a player of a
    // Club its caller doesn't manage)
    const carl = await person(h, undefined, 'Carl Elsewhere');
    const other = await createSpace(carl.client, 'Elsewhere');
    await h.db
      .prepare('INSERT INTO club_players (space_id, player_id, name, name_key, active, added_by, added_at, updated_at, pending_since, pending_by) VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6, ?6, ?6, ?5)')
      .bind(other.id, sam, 'Sam E', 'sam e', carl.user.id, h.now - 1000)
      .run();
    const place = (pid: string) => h.db.prepare('SELECT pending_since, pending_by, declined_at FROM club_players WHERE space_id = ?1 AND player_id = ?2').bind(other.id, pid).first<any>();
    const r = await merge(w.owner, sam, raf);
    expectStatus(r, 200, "the owner of Joe's merges: a waiting place elsewhere isn't a Club of Sam's yet");
    assert.deepEqual({ ...(await place(raf)) }, { pending_since: h.now - 1000, pending_by: carl.user.id, declined_at: null }, 'still waiting, now on Raf');
    expectStatus(await undo(w.owner, r.json.mergeId), 200);
    assert.deepEqual({ ...(await place(sam)) }, { pending_since: h.now - 1000, pending_by: carl.user.id, declined_at: null }, 'waiting again on Sam');
    assert.equal(await place(raf), null, "the place the merge made for Raf went with the undo");
    await assertRatingsReplay(h, 'waiting place merged and un-merged');
  });
});
