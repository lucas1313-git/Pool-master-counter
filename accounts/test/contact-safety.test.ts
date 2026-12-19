// 🔐 A player's contact details and account link (2026-12-09, the signed-in night test: a cheating manager, "Raf", took
// over a player's identity by changing her email to his sock puppet's address - whose GET /players/me then linked
// itself to her whole history). The owner's A5, one describe per rule, and B5's links that are safe (a NEW player,
// a member's own roster name, a membership to the account's own player):
//   A5.1 a played or linked player's email and phone: the owner of every Club they play in, or a super manager;
//   A5.2 a new email counts once the link sent to it is confirmed; the old address is told; a phone at once;
//   A5.3 no account linked because a manager typed its address: "🔗 Is this you?", a manager confirms;
//   A5.4 the Activity line names the player and masks both values - from the change's own record.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Harness } from './helpers.ts';
import { addPlayer, clubWorld, recordOk } from './club-helpers.ts';
import { count, createSpace, expectStatus, person, spaceHarness } from './space-helpers.ts';

let h: Harness;
beforeEach(() => {
  h = spaceHarness();
});
afterEach(() => {
  h.close();
});

const KAYLA = { email: 'kayla@example.com', phone: '+1 514 555 0101' };
const contactOf = async (client: { get(p: string): Promise<any> }, spaceId: string, playerId: string) =>
  (await client.get(`/spaces/${spaceId}/players?inactive=1`)).json.players.find((p: any) => p.playerId === playerId);
const userIdOf = async (playerId: string) => (await h.db.prepare('SELECT user_id FROM players WHERE id = ?1').bind(playerId).first<{ user_id: string | null }>())?.user_id ?? null;
const tokenOf = (to: string) => {
  const m = h.outbox.latest(to, 'player-email-confirm');
  assert.ok(m, `a confirmation link for ${to}`);
  const link = new URL(m.link);
  assert.equal(link.pathname, '/verify-email');
  assert.equal(link.searchParams.get('for'), 'player');
  return link.searchParams.get('token')!;
};

describe('A5.1 a played or linked player\'s email and phone: the owner of every Club they play in', () => {
  it('a manager gets 403 owner_only once the player has a game (counted or not) - the owner and a super manager may', async () => {
    const w = await clubWorld(h);
    const kayla = await addPlayer(w.owner.client, w.spaceId, 'Kayla', KAYLA);
    const bo = await addPlayer(w.owner.client, w.spaceId, 'Bo');
    // no game yet, no account: a manager of all her Clubs still may (the rule before)
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/players/${kayla}/update`, { phone: '+1 514 555 0102' }), 200);
    const g = await recordOk(w.manager.client, w.spaceId, { winners: [kayla], losers: [bo] });
    // a game taken back still counts as "has games"
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/void`, { reason: 'x' }), 200);
    for (const body of [{ email: 'raf.sock@example.test' }, { phone: '+1 514 555 0199' }, { email: null }]) {
      const r = await w.manager.client.post(`/spaces/${w.spaceId}/players/${kayla}/update`, body);
      expectStatus(r, 403, JSON.stringify(body));
      assert.equal(r.json.error, 'owner_only');
    }
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${kayla}/update`, { phone: '+1 514 555 0103' }), 200);
    expectStatus(await w.admin.client.post(`/spaces/${w.spaceId}/players/${kayla}/update`, { phone: '+1 514 555 0104' }), 200);
    assert.equal((await contactOf(w.owner.client, w.spaceId, kayla)).contact.phone, '+15145550104');
  });

  it('a player in two Clubs: the owner of one of them (a manager of the other) is refused too; so is a linked player\'s with no game', async () => {
    const w = await clubWorld(h);
    const kayla = await addPlayer(w.owner.client, w.spaceId, 'Kayla', KAYLA);
    const bo = await addPlayer(w.owner.client, w.spaceId, 'Bo');
    // (Joe's owner manages the bar: Kayla goes on its roster at once)
    expectStatus(await w.owner.client.post(`/spaces/${w.barId}/players`, { name: 'Kayla', playerId: kayla }), 200);
    await recordOk(w.owner.client, w.spaceId, { winners: [kayla], losers: [bo] });
    for (const who of [w.owner, w.barOwner, w.manager]) {
      const space = who === w.barOwner ? w.barId : w.spaceId;
      const r = await who.client.post(`/spaces/${space}/players/${kayla}/update`, { email: 'raf.sock@example.test' });
      expectStatus(r, 403);
      assert.equal(r.json.error, 'owner_only');
    }
    expectStatus(await w.admin.client.post(`/spaces/${w.barId}/players/${kayla}/update`, { phone: '+1 514 555 0105' }), 200);
    // linked, no game: the owner's too
    const lee = await person(h, 'lee@example.com', 'Lee');
    const leeP = await addPlayer(w.owner.client, w.spaceId, 'Lee', { email: 'lee@example.com' });
    expectStatus(await lee.client.post(`/players/${leeP}/claim`, {}), 202);
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/players/${leeP}/link-requests/${lee.user.id}/confirm`, {}), 200);
    const r = await w.manager.client.post(`/spaces/${w.spaceId}/players/${leeP}/update`, { phone: '+1 514 555 0106' });
    assert.equal(r.json.error, 'owner_only');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${leeP}/update`, { phone: '+1 514 555 0106' }), 200);
  });
});

describe('A5.2 a new email counts once the link sent to it is confirmed; the old address is told', () => {
  it('waits ("waiting for confirmation at r***@example.test"), told to the old address, applies from the link - once; no typed text in either email', async () => {
    const w = await clubWorld(h);
    const kayla = await addPlayer(w.owner.client, w.spaceId, 'Kayla', KAYLA);
    const r = await w.owner.client.post(`/spaces/${w.spaceId}/players/${kayla}/update`, { email: 'Raf.Sock@Example.test' });
    expectStatus(r, 200);
    assert.deepEqual(r.json.emailPending, { to: 'r***@example.test', expiresAt: h.now + 3 * 86_400_000 });
    assert.equal(r.json.player.contact.email, 'kayla@example.com', 'nothing changes before the link');
    assert.deepEqual((await contactOf(w.manager.client, w.spaceId, kayla)).emailPending, r.json.emailPending, '/manage shows it too');
    await h.settle();
    const confirm = h.outbox.latest('raf.sock@example.test', 'player-email-confirm')!;
    const notice = h.outbox.latest('kayla@example.com', 'player-email-notice')!;
    assert.ok(notice, 'the old address is told');
    for (const m of [confirm, notice]) {
      for (const typed of ['Kayla', "Joe's", 'Olive', 'raf.sock', 'Raf']) assert.ok(!m.text.includes(typed) && !m.html.includes(typed), `${m.kind} has no "${typed}"`);
      assert.ok(m.text.includes('C-000001'), `${m.kind}: the Club's number only`);
    }
    assert.ok(!notice.link.includes('token'), 'the notice carries no link code');
    // the link, opened and confirmed (no session needed): the new address is hers; used once
    const token = tokenOf('raf.sock@example.test');
    expectStatus(await h.client().post('/players/email/confirm', { token }), 200);
    assert.equal((await contactOf(w.owner.client, w.spaceId, kayla)).contact.email, 'raf.sock@example.test');
    assert.equal((await contactOf(w.owner.client, w.spaceId, kayla)).emailPending, undefined);
    const again = await h.client().post('/players/email/confirm', { token });
    expectStatus(again, 400);
    assert.equal(again.json.error, 'invalid_token');
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM player_contact_changes WHERE new_value IS NOT NULL'), 0, 'the new value kept only while it waits');
  });

  it('a link replaced by a newer change, or past its 3 days, changes nothing; a phone and a removal apply at once', async () => {
    const w = await clubWorld(h);
    const kayla = await addPlayer(w.owner.client, w.spaceId, 'Kayla', KAYLA);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${kayla}/update`, { email: 'first@example.com' }), 200);
    await h.settle();
    const first = tokenOf('first@example.com');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${kayla}/update`, { email: 'second@example.com' }), 200);
    await h.settle();
    const second = tokenOf('second@example.com');
    expectStatus(await h.client().post('/players/email/confirm', { token: first }), 400, 'replaced');
    h.advance(3 * 86_400_000 + 1);
    expectStatus(await h.client().post('/players/email/confirm', { token: second }), 400, 'expired');
    assert.equal((await contactOf(w.owner.client, w.spaceId, kayla)).contact.email, 'kayla@example.com');
    const phone = await w.owner.client.post(`/spaces/${w.spaceId}/players/${kayla}/update`, { phone: '+1 514 555 0202' });
    assert.equal(phone.json.player.contact.phone, '+15145550202', 'a phone at once (no SMS to confirm it)');
    const gone = await w.owner.client.post(`/spaces/${w.spaceId}/players/${kayla}/update`, { email: null });
    assert.equal(gone.json.player.contact.email, null, 'a removal at once');
    await h.settle();
    assert.ok(h.outbox.latest('kayla@example.com', 'player-email-notice')!.text.includes('removed'), 'the old address told it was removed');
    expectStatus(await h.client().post('/players/email/confirm', { token: 'x'.repeat(43) }), 400);
  });
});

describe('A5.3 no account is linked because a manager typed its address: "🔗 Is this you?", a manager confirms', () => {
  it("the sock puppet whose address a manager typed is only offered the player; a manager of one of her Clubs confirms - player_account_linked in each of them", async () => {
    const w = await clubWorld(h);
    const kayla = await addPlayer(w.owner.client, w.spaceId, 'Kayla', { email: 'raf.sock@example.test' });
    h.advance(1000); // (her first Club is the one the suggestion names)
    expectStatus(await w.owner.client.post(`/spaces/${w.barId}/players`, { name: 'Kayla B', playerId: kayla }), 200);
    const sock = await person(h, 'raf.sock@example.test', 'Totally Kayla');
    const me = await sock.client.get('/players/me');
    expectStatus(me, 200);
    assert.deepEqual(me.json, {
      player: null,
      suggestion: { playerId: kayla, name: 'Kayla', club: { id: w.spaceId, name: "Tuesday 8-Ball at Joe's", serial: 'C-000001' }, requested: false },
    });
    assert.equal(await userIdOf(kayla), null, 'GET /players/me linked nothing');
    assert.equal((await sock.client.get(`/players/${kayla}/history`)).status, 404, 'and sees nothing of her');
    // "Yes, that's me": a request, in each of her Clubs' Activity
    expectStatus(await sock.client.post(`/players/${kayla}/claim`, {}), 202);
    assert.equal((await sock.client.get('/players/me')).json.suggestion.requested, true);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_events WHERE type = 'player_link_requested'"), 2);
    // the managers see it on the roster; a player of the Club can't answer, a stranger finds nothing
    const row = await contactOf(w.manager.client, w.spaceId, kayla);
    assert.deepEqual(row.linkRequests.map((q: any) => [q.userId, q.email]), [[sock.user.id, 'raf.sock@example.test']]);
    assert.equal((await contactOf(w.player.client, w.spaceId, kayla)).linkRequests, undefined);
    const path = `/spaces/${w.spaceId}/players/${kayla}/link-requests/${sock.user.id}`;
    expectStatus(await w.player.client.post(`${path}/confirm`, {}), 403);
    expectStatus(await w.outsider.client.post(`${path}/confirm`, {}), 404);
    expectStatus(await w.barOwner.client.post(`/spaces/${w.barId}/players/${kayla}/link-requests/${w.owner.user.id}/confirm`, {}), 404, 'no such request');
    expectStatus(await w.manager.client.post(`${path}/confirm`, {}), 200);
    assert.equal(await userIdOf(kayla), sock.user.id);
    assert.equal((await sock.client.get('/players/me')).json.player.playerId, kayla);
    const linked = (await h.db.prepare("SELECT space_id, actor_user_id, target_user_id FROM space_events WHERE type = 'player_account_linked' ORDER BY space_id").all<any>()).results;
    assert.deepEqual(linked.map((e) => e.space_id).sort(), [w.spaceId, w.barId].sort(), "player_account_linked in each of her Clubs");
    assert.ok(linked.every((e) => e.actor_user_id === w.manager.user.id && e.target_user_id === sock.user.id));
  });

  it("the manager who set a player's email doesn't also confirm the link at that address - another manager or the owner does (2026-12-10)", async () => {
    const w = await clubWorld(h);
    // (no games, no account: a manager of every Club she's on may change her email - and did, to his sock puppet's)
    const newbie = await addPlayer(w.owner.client, w.spaceId, 'Newbie');
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/players/${newbie}/update`, { email: 'manny.sock@example.test' }), 200);
    await h.settle();
    expectStatus(await h.client().post('/players/email/confirm', { token: tokenOf('manny.sock@example.test') }), 200);
    const sock = await person(h, 'manny.sock@example.test', 'Totally Newbie');
    expectStatus(await sock.client.post(`/players/${newbie}/claim`, {}), 202);
    const path = `/spaces/${w.spaceId}/players/${newbie}/link-requests/${sock.user.id}/confirm`;
    const self = await w.manager.client.post(path, {});
    expectStatus(self, 403, 'the manager who set the address');
    assert.match(self.json.message, /another manager, the owner or a super manager/);
    assert.equal(await userIdOf(newbie), null);
    expectStatus(await w.owner.client.post(path, {}), 200, 'the owner confirms');
    assert.equal(await userIdOf(newbie), sock.user.id);
  });

  it('declined or "not me": no suggestion again; an emailed invitation naming her player links the scoreboard name only - never the player', async () => {
    const w = await clubWorld(h);
    const kayla = await addPlayer(w.owner.client, w.spaceId, 'Kayla', { email: 'kayla@example.com' });
    const kay = await person(h, 'kayla@example.com', 'Kayla');
    expectStatus(await kay.client.post(`/players/${kayla}/claim`, {}), 202);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${kayla}/link-requests/${kay.user.id}/decline`, {}), 200);
    assert.deepEqual((await kay.client.get('/players/me')).json, { player: null, suggestion: null });
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_events WHERE type = 'player_link_declined'"), 1);
    expectStatus(await kay.client.post(`/players/${kayla}/claim`, {}), 404, 'no longer offered');
    // another player, "not me"
    const other = await addPlayer(w.barOwner.client, w.barId, 'K.', { email: 'kayla@example.com' });
    assert.equal((await kay.client.get('/players/me')).json.suggestion.playerId, other);
    expectStatus(await kay.client.post(`/players/${other}/not-me`, {}), 200);
    assert.equal((await kay.client.get('/players/me')).json.suggestion, null);
    // the invitation path (joinInvitedSpaces): in the Club, linked to the name "Kayla" on the scoreboard - the player stays unlinked
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'kayla@example.com', playerName: 'Kayla' }), 202);
    expectStatus(await kay.client.get('/spaces'), 200);
    assert.equal((await kay.client.get(`/spaces/${w.spaceId}`)).json.space.me.playerName, 'Kayla');
    assert.equal(await userIdOf(kayla), null);
    assert.equal(await userIdOf(other), null);
  });
});

describe('A5.4 the Activity line names the player and masks both values', () => {
  it('"Olive changed Kayla\'s email from k***@example.com to r***@example.test" - read from the change\'s record, never stored in the trail', async () => {
    const w = await clubWorld(h);
    const kayla = await addPlayer(w.owner.client, w.spaceId, 'Kayla', KAYLA);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${kayla}/update`, { email: 'raf.sock@example.test', phone: '+1 514 555 0202' }), 200);
    const evs = (await w.owner.client.get(`/spaces/${w.spaceId}/events`)).json.events.filter((e: any) => e.type === 'club_player_updated');
    const byField = new Map(evs.map((e: any) => [e.info.field, e]));
    const email = byField.get('email') as any;
    assert.equal(email.actor.userId, w.owner.user.id);
    assert.match(email.detail, /^contact:[0-9a-f-]{36}$/);
    assert.deepEqual(email.info, { playerName: 'Kayla', field: 'email', from: 'k***@example.com', to: 'r***@example.test', state: 'waiting', expiresAt: h.now + 3 * 86_400_000 });
    assert.deepEqual((byField.get('phone') as any).info, { playerName: 'Kayla', field: 'phone', from: '•••• 0101', to: '•••• 0202', state: 'applied' });
    // the bar's trail names her by the bar's name for her (and an Activity line is no place for the full values)
    await h.settle();
    expectStatus(await h.client().post('/players/email/confirm', { token: tokenOf('raf.sock@example.test') }), 200);
    const after = (await w.owner.client.get(`/spaces/${w.spaceId}/events`)).json.events.find((e: any) => e.info?.field === 'email');
    assert.equal(after.info.state, 'confirmed');
    const trail = JSON.stringify((await h.db.prepare('SELECT * FROM space_events').all()).results);
    for (const secret of ['kayla@example.com', 'raf.sock', '5145550', 'Kayla', '***']) assert.ok(!trail.includes(secret), `no "${secret}" in space_events`);
    // a player of the Club: no Activity at all
    expectStatus(await w.player.client.get(`/spaces/${w.spaceId}/events`), 403);
  });
});

describe('B5 the links that are safe', () => {
  it('B5.1 a NEW player with the confirmed address of a member of this Club: linked at once (not a stranger\'s address, not a contradicting phone)', async () => {
    const w = await clubWorld(h);
    const linked = await w.owner.client.post(`/spaces/${w.spaceId}/players`, { name: 'Pat', email: w.player.user.email });
    expectStatus(linked, 201);
    assert.equal(linked.json.player.member, true);
    assert.equal(await userIdOf(linked.json.player.playerId), w.player.user.id);
    const ev = await h.db.prepare("SELECT space_id, actor_user_id, target_user_id FROM space_events WHERE type = 'player_account_linked'").first<any>();
    assert.deepEqual({ ...ev }, { space_id: w.spaceId, actor_user_id: w.owner.user.id, target_user_id: w.player.user.id });
    // an account that isn't a member here: offered, not linked
    const stranger = await person(h, 'stranger@example.com');
    const s = await addPlayer(w.owner.client, w.spaceId, 'Stan', { email: 'stranger@example.com' });
    assert.equal(await userIdOf(s), null);
    assert.equal((await stranger.client.get('/players/me')).json.suggestion.playerId, s);
    // a member's address with a phone that contradicts theirs: not them
    const m = await addPlayer(w.owner.client, w.spaceId, 'Manny?', { email: w.manager.user.email, phone: '+1 514 555 0999' });
    assert.equal(await userIdOf(m), null);
    // an existing player's address changed to a member's: never linked (A5.2: it even waits for its link)
    const old = await addPlayer(w.owner.client, w.spaceId, 'Old');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${old}/update`, { email: w.manager.user.email }), 200);
    await h.settle();
    expectStatus(await h.client().post('/players/email/confirm', { token: tokenOf(w.manager.user.email) }), 200);
    assert.equal(await userIdOf(old), null);
  });

  it('B5.2 a member given a roster name not on the roster: a new roster player, linked to them if they have none', async () => {
    const w = await clubWorld(h);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/player`, { playerName: 'Pat' }), 200);
    const pat = (await w.owner.client.get(`/spaces/${w.spaceId}/players`)).json.players.find((p: any) => p.name === 'Pat');
    assert.deepEqual([pat.member, pat.memberRole, pat.memberUserId], [true, 'player', w.player.user.id]);
    assert.equal(await userIdOf(pat.playerId), w.player.user.id);
    assert.deepEqual(
      (await h.db.prepare("SELECT type, detail FROM space_events WHERE type IN ('club_player_added', 'player_account_linked') ORDER BY id").all<any>()).results.map((e) => [e.type, e.detail]),
      [['club_player_added', 'new'], ['player_account_linked', null]],
    );
    // a name already on the roster: nothing new
    const bo = await addPlayer(w.owner.client, w.spaceId, 'Bo');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.manager.user.id}/player`, { playerName: 'Bo' }), 200);
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM club_players WHERE space_id = ?1', w.spaceId), 2);
    assert.equal(await userIdOf(bo), null, 'an existing player is never linked by a name');
    // the member has a player already (Pat): a second name makes an unlinked player
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/player`, { playerName: 'Patricia' }), 200);
    const patricia = (await w.owner.client.get(`/spaces/${w.spaceId}/players`)).json.players.find((p: any) => p.name === 'Patricia');
    assert.equal(await userIdOf(patricia.playerId), null);
  });

  it('B5.4 an account joining a Club whose roster has its own player: the membership linked to that name', async () => {
    const w = await clubWorld(h);
    const kay = await person(h, 'kayla@example.com', 'Kayla');
    const kayla = await addPlayer(w.owner.client, w.spaceId, 'Kayla', { email: 'kayla@example.com' });
    expectStatus(await kay.client.post(`/players/${kayla}/claim`, {}), 202);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${kayla}/link-requests/${kay.user.id}/confirm`, {}), 200);
    // she joins Joe's with its code: linked to "Kayla" there at once
    expectStatus(await kay.client.post('/spaces/join', { inviteCode: w.inviteCode }), 200);
    assert.equal((await kay.client.get(`/spaces/${w.spaceId}`)).json.space.me.playerName, 'Kayla');
    const ev = (await w.owner.client.get(`/spaces/${w.spaceId}/events`)).json.events.find((e: any) => e.type === 'player_linked');
    assert.deepEqual([ev.detail, ev.info], ['own', { own: true }]);
    // a Club whose roster doesn't have her: joined, no name
    const other = await createSpace(w.barOwner.client, 'Other');
    expectStatus(await kay.client.post('/spaces/join', { inviteCode: other.inviteCode }), 200);
    assert.equal((await kay.client.get(`/spaces/${other.id}`)).json.space.me.playerName, null);
  });
});
