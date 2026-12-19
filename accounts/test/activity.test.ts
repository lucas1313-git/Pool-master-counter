// 🔎 Activity that can be used to hunt, and renames that leave a trace (2026-12-09, the signed-in night test - findings
// A7 and A13): every line names its target (the player, the invited address masked, a rename's old and new names), the
// trail filters by kind, by who did it and by the player, an account unlinked shows in the player's Clubs, each member
// shows how many games they recorded - and a player with games is renamed by the owner only, never onto a name that's
// taken in another way, with "(was Denis)" on the roster and the Leaderboard for a week.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Harness } from './helpers.ts';
import { addPlayer, nextTs, recordOk } from './club-helpers.ts';
import { expectStatus, spaceHarness, world, type World } from './space-helpers.ts';

let h: Harness;
let w: World;
const DAY = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  h = spaceHarness();
  w = await world(h);
});
afterEach(() => {
  h.close();
});

/** Games by the owner, a minute apart, within the last hour (on time, as a board sends them). */
async function play(winner: string, loser: string, n = 1): Promise<void> {
  nextTs(h.now - 60 * 60_000);
  for (let i = 0; i < n; i++) await recordOk(w.owner.client, w.spaceId, { winners: [winner], losers: [loser] });
}

const trail = async (query = '') => {
  const r = await w.owner.client.get(`/spaces/${w.spaceId}/events${query}`);
  expectStatus(r, 200, 'events ' + query);
  return r.json.events as any[];
};

describe('🔎 every line names its target', () => {
  it('a player added, taken off and put back: their name in this Club on each line', async () => {
    const denis = await addPlayer(w.manager.client, w.spaceId, 'Denis');
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/players/${denis}/update`, { active: false }), 200);
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/players/${denis}/update`, { active: true }), 200);
    const lines = (await trail()).filter((e) => e.targetPlayerId === denis);
    assert.deepEqual(lines.map((e) => e.detail).sort(), ['active', 'inactive', 'new'].sort());
    assert.ok(lines.every((e) => e.info?.playerName === 'Denis'), JSON.stringify(lines.map((e) => e.info)));
  });

  it('an invitation by email: its role and the address masked as the invitations list shows it - never the address itself', async () => {
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'kayla.smith@example.com', role: 'starter' }), 202);
    const line = (await trail()).find((e) => e.type === 'invite_created');
    assert.ok(line, 'the invitation is in the trail');
    assert.equal(line.info.role, 'starter');
    assert.match(line.info.emailHint, /\*/);
    assert.equal(JSON.stringify(line).includes('kayla.smith@example.com'), false);
    const stored = await h.db.prepare("SELECT detail FROM space_events WHERE type = 'invite_created'").first<{ detail: string }>();
    assert.equal(stored!.detail.includes('@'), false, 'nothing of the address in space_events');
  });

  it('a rename: "Denis → Sam" (kept in its own table, the event only points at it)', async () => {
    const denis = await addPlayer(w.owner.client, w.spaceId, 'Denis');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${denis}/update`, { name: 'Sam' }), 200);
    const line = (await trail()).find((e) => e.type === 'club_player_updated' && e.detail.startsWith('name'));
    assert.deepEqual({ old: line.info.oldName, new: line.info.newName, now: line.info.playerName }, { old: 'Denis', new: 'Sam', now: 'Sam' });
    const stored = await h.db.prepare("SELECT detail FROM space_events WHERE type = 'club_player_updated' AND detail LIKE 'name%'").first<{ detail: string }>();
    assert.match(stored!.detail, /^name;rename:[A-Za-z0-9_-]+$/);
  });

  it("an account unlinked by a super manager shows in each of the player's Clubs", async () => {
    const pat = await addPlayer(w.owner.client, w.spaceId, 'Pat');
    await h.db.prepare('UPDATE players SET user_id = ?2 WHERE id = ?1').bind(pat, w.player.user.id).run();
    expectStatus(await w.admin.client.post(`/players/${pat}/unlink`, {}), 200);
    const line = (await trail()).find((e) => e.type === 'player_account_unlinked');
    assert.ok(line, "in the Club's own trail");
    assert.equal(line.spaceId, w.spaceId);
    assert.equal(line.info.playerName, 'Pat');
  });
});

describe('🔎 filters', () => {
  it('by kind, by who did it, by the player - and a kind that does not exist is refused', async () => {
    const ann = await addPlayer(w.owner.client, w.spaceId, 'Ann');
    const bo = await addPlayer(w.manager.client, w.spaceId, 'Bo');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${bo}/update`, { name: 'Bob' }), 200);
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/players/${ann}/update`, { active: false }), 200);

    const renames = await trail('?kind=renames');
    assert.deepEqual(renames.map((e) => e.info.newName), ['Bob']);
    const roster = await trail('?kind=roster');
    assert.ok(roster.length >= 3 && roster.every((e) => e.type === 'club_player_added' || e.detail === 'inactive'), JSON.stringify(roster.map((e) => [e.type, e.detail])));
    const byManager = await trail(`?actor=${w.manager.user.id}`);
    assert.ok(byManager.length >= 2 && byManager.every((e) => e.actor.userId === w.manager.user.id));
    const aboutAnn = await trail(`?player=${ann}`);
    assert.ok(aboutAnn.length === 2 && aboutAnn.every((e) => e.targetPlayerId === ann));
    const both = await trail(`?kind=renames,roster&actor=${w.owner.user.id}`);
    assert.ok(both.length === 2, 'Ann added and Bo renamed, by the owner');

    expectStatus(await w.owner.client.get(`/spaces/${w.spaceId}/events?kind=everything`), 400, 'unknown kind');
    expectStatus(await w.owner.client.get(`/spaces/${w.spaceId}/events?actor=not%20an%20id`), 400, 'bad actor');
    const admin = await w.admin.client.get(`/admin/events?spaceId=${w.spaceId}&kind=renames`);
    expectStatus(admin, 200);
    assert.deepEqual(admin.json.events.map((e: any) => e.info.newName), ['Bob'], '/admin: the same filters, by Club');
  });
});

describe('🔎 Members: games each one recorded', () => {
  it('counts the live games each member sent in this Club', async () => {
    const ann = await addPlayer(w.owner.client, w.spaceId, 'Ann');
    const bo = await addPlayer(w.owner.client, w.spaceId, 'Bo');
    await play(ann, bo, 3);
    const view = await w.owner.client.get(`/spaces/${w.spaceId}`);
    const members = view.json.space?.members ?? view.json.members;
    const by = (id: string) => members.find((m: any) => m.userId === id).gamesRecorded;
    assert.equal(by(w.owner.user.id), 3);
    assert.equal(by(w.manager.user.id), 0);
  });
});

describe('✏️ renames (finding A13)', () => {
  it("a player with games here is renamed by the owner only; one without, by a manager as before", async () => {
    const denis = await addPlayer(w.owner.client, w.spaceId, 'Denis');
    const zoe = await addPlayer(w.owner.client, w.spaceId, 'Zoe');
    const fresh = await addPlayer(w.manager.client, w.spaceId, 'Newbie');
    await play(zoe, denis, 2);
    const refused = await w.manager.client.post(`/spaces/${w.spaceId}/players/${denis}/update`, { name: 'Dennis' });
    expectStatus(refused, 403, 'a manager renaming a played player');
    assert.equal(refused.json.error, 'owner_only');
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/players/${denis}/update`, { name: 'denis' }), 200, 'the same name, folded: not a rename');
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/players/${fresh}/update`, { name: 'Newcomer' }), 200, 'no games: a manager may');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${denis}/update`, { name: 'Dennis' }), 200, 'the owner may');
  });

  it("never onto a member's scoreboard name, nor the name of a player taken off the roster in the last 30 days", async () => {
    const denis = await addPlayer(w.owner.client, w.spaceId, 'Denis');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/player`, { playerName: 'Pat P' }), 200);
    const linked = await w.owner.client.post(`/spaces/${w.spaceId}/players/${denis}/update`, { name: 'pat p' });
    expectStatus(linked, 409, "a member's scoreboard name");
    assert.equal(linked.json.error, 'name_reserved');
    assert.equal(linked.json.reason, 'member_link');

    const kayla = await addPlayer(w.owner.client, w.spaceId, 'Kayla');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${kayla}/update`, { active: false }), 200);
    const removed = await w.owner.client.post(`/spaces/${w.spaceId}/players/${denis}/update`, { name: 'Kayla' });
    expectStatus(removed, 409, 'a name taken off the roster this week');
    assert.equal(removed.json.reason, 'recently_removed');
    // (31 days on - the roster row's time moved back rather than the clock, which would sign everyone out)
    await h.db.prepare('UPDATE club_players SET updated_at = updated_at - ?2 WHERE player_id = ?1').bind(kayla, 31 * DAY).run();
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${denis}/update`, { name: 'Kayla' }), 200, 'free again after 30 days');
  });

  it('never onto the name of a player merged away from this Club in the last 30 days (the night test: Denis renamed onto "Sam")', async () => {
    const raf = await addPlayer(w.owner.client, w.spaceId, 'Raf');
    const sam = await addPlayer(w.owner.client, w.spaceId, 'Sam');
    const denis = await addPlayer(w.owner.client, w.spaceId, 'Denis');
    const zoe = await addPlayer(w.owner.client, w.spaceId, 'Zoe');
    await play(sam, zoe, 2);
    await play(zoe, denis, 1);
    expectStatus(await w.owner.client.post('/players/merge', { fromPlayerId: sam, intoPlayerId: raf }), 200, 'Sam merged into Raf');
    const onto = await w.owner.client.post(`/spaces/${w.spaceId}/players/${denis}/update`, { name: 'Sam' });
    expectStatus(onto, 409, "Denis renamed onto the merged player's name");
    assert.equal(onto.json.reason, 'recently_merged');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${raf}/update`, { name: 'Sam' }), 200, 'the kept player himself may take it');
  });

  it('"(was Denis)" on the roster and the Leaderboard for 7 days', async () => {
    const denis = await addPlayer(w.owner.client, w.spaceId, 'Denis');
    const zoe = await addPlayer(w.owner.client, w.spaceId, 'Zoe');
    await play(zoe, denis, 1);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${denis}/update`, { name: 'Dennis' }), 200);
    const was = async () => {
      const roster = (await w.owner.client.get(`/spaces/${w.spaceId}/players`)).json.players.find((p: any) => p.playerId === denis);
      const board = (await w.owner.client.get(`/spaces/${w.spaceId}/leaderboard`)).json.players.find((p: any) => p.playerId === denis);
      return [roster.name, roster.wasName ?? null, board.name, board.wasName ?? null];
    };
    assert.deepEqual(await was(), ['Dennis', 'Denis', 'Dennis', 'Denis']);
    h.advance(8 * DAY);
    assert.deepEqual(await was(), ['Dennis', null, 'Dennis', null]);
  });
});
