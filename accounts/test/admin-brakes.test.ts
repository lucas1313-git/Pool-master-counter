// 🚫 The super admin's brakes and the Club's door (2026-12-09, the signed-in night test: "owning an unapproved Club gave
// Club-creation rights forever, accounts couldn't be disabled, and nobody alerted the super admin", "a posted invite code
// let anyone in"). The owner's words: "Only Clubs that count for ratings, and that the person didn't create themselves,
// give the right to create Clubs. Each account may have at most 1 Club waiting for approval"; "/admin › Accounts gets
// 🚫 Disable account / Enable (signs them out, blocks sign-in, sets their Clubs to ⏳) and No new Clubs"; "Email every
// super manager when a Club starts waiting for approval"; "a Club setting New members by code need approval (off by
// default; when on, POST /spaces/join creates a join request), and always notify managers in-app when someone joins
// with the code".
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { GOOD_PASSWORD, type Harness } from './helpers.ts';
import { addPasskey, passkeySignIn, SoftAuthenticator } from './passkey-helpers.ts';
import { count, createSpace, expectStatus, joinVia, person, roleIn, siteManagerPerson, spaceHarness, SPACE_NAME, world, type Person } from './space-helpers.ts';

let h: Harness;
afterEach(() => {
  h.close();
});

const DAY = 24 * 60 * 60 * 1000;
const modeOf = async (spaceId: string) => (await h.db.prepare('SELECT ratings_mode FROM spaces WHERE id = ?1').bind(spaceId).first<{ ratings_mode: string }>())!.ratings_mode;

/** The production defaults: admins create Clubs, a new one waits for approval. */
function productionHarness(): Harness {
  return spaceHarness({ env: { CLUB_CREATION: 'admins', NEW_CLUB_RATINGS: 'approval' } });
}

/** The super manager's Club (counts at once) with `who` made a manager there - an admin of a counted Club someone else made. */
async function managerOfBossClub(boss: Person, who: Person): Promise<string> {
  const { id, inviteCode } = await createSpace(boss.client, 'Boss Club');
  await joinVia(boss.client, who.client, id, inviteCode);
  expectStatus(await boss.client.post(`/spaces/${id}/members/${who.user.id}/role`, { role: 'manager' }), 200, 'make a manager');
  return id;
}

describe('🏛 who may create a Club: only counted Clubs someone else made, one waiting at most', () => {
  beforeEach(() => {
    h = productionHarness();
  });

  it("a Club of your own making - even one that counts - gives no right to create another; a counted one someone else made does", async () => {
    const boss = await siteManagerPerson(h);
    const olive = await person(h, undefined, 'Olive Owner');
    const bossClub = await managerOfBossClub(boss, olive);
    const mine = await createSpace(olive.client, 'Olive Club');
    expectStatus(await boss.client.post(`/admin/spaces/${mine.id}/ratings`, { mode: 'counted' }), 200, 'approve hers');
    // (out of the Boss Club: hers alone - counted, but her own)
    expectStatus(await olive.client.post(`/spaces/${bossClub}/leave`, {}), 204);
    const r = await olive.client.post('/spaces', { name: 'Another' });
    expectStatus(r, 403, 'her own Club gives nothing');
    assert.equal(r.json.error, 'cannot_create_club');
    assert.equal((await olive.client.get('/spaces')).json.canCreateClub, false);
    // (handed a Club someone else made, that counts: she may again)
    const other = await createSpace(boss.client, 'Handed over');
    await joinVia(boss.client, olive.client, other.id, other.inviteCode);
    expectStatus(await boss.client.post(`/spaces/${other.id}/transfer`, { userId: olive.user.id }), 202);
    expectStatus(await olive.client.post(`/spaces/${other.id}/transfer/accept`, {}), 200);
    assert.equal((await olive.client.get('/spaces')).json.canCreateClub, true);
  });

  it('an admin of a Club ⏳ waiting or 🚫 left out gets nothing from it', async () => {
    const boss = await siteManagerPerson(h);
    const olive = await person(h, undefined, 'Olive Owner');
    const max = await person(h, undefined, 'Max Manager');
    await managerOfBossClub(boss, olive);
    const waiting = await createSpace(olive.client, 'Olive Club');
    assert.equal(await modeOf(waiting.id), 'pending');
    await joinVia(olive.client, max.client, waiting.id, waiting.inviteCode, 'manager');
    expectStatus(await max.client.post('/spaces', { name: 'Max Club' }), 403, 'a manager of a waiting Club');
    expectStatus(await boss.client.post(`/admin/spaces/${waiting.id}/ratings`, { mode: 'excluded' }), 200);
    expectStatus(await max.client.post('/spaces', { name: 'Max Club' }), 403, 'a manager of a left-out Club');
    expectStatus(await boss.client.post(`/admin/spaces/${waiting.id}/ratings`, { mode: 'counted' }), 200);
    expectStatus(await max.client.post('/spaces', { name: 'Max Club' }), 201, 'a manager of a counted Club Olive made');
  });

  it('⏳ at most one Club waiting for approval: the second is 409 club_waiting - until the first is approved; super managers are exempt', async () => {
    const boss = await siteManagerPerson(h);
    const olive = await person(h, undefined, 'Olive Owner');
    await managerOfBossClub(boss, olive);
    const first = await createSpace(olive.client, 'First');
    const r = await olive.client.post('/spaces', { name: 'Second' });
    expectStatus(r, 409, 'a second one waiting');
    assert.equal(r.json.error, 'club_waiting');
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM spaces WHERE created_by = ?1", olive.user.id), 1);
    expectStatus(await boss.client.post(`/admin/spaces/${first.id}/ratings`, { mode: 'counted' }), 200);
    expectStatus(await olive.client.post('/spaces', { name: 'Second' }), 201, 'the first approved');
    for (const name of ['B1', 'B2', 'B3']) expectStatus(await boss.client.post('/spaces', { name }), 201, `the super manager's ${name}`);
  });

  it("an import kept as a new Club keeps the same rule (409 club_waiting) - and, made, tells the super managers", async () => {
    const boss = await siteManagerPerson(h);
    const olive = await person(h, undefined, 'Olive Owner');
    await managerOfBossClub(boss, olive);
    const first = await createSpace(olive.client, 'First');
    const imp = await olive.client.post('/imports', { label: 'My phone' });
    expectStatus(imp, 201);
    const id = imp.json.import.id;
    const ts = new Date(h.now - DAY).toISOString();
    expectStatus(await olive.client.post(`/imports/${id}/batches`, { gameHistory: [{ ts, gameType: '8ball', winnerNames: ['Ana'], opponentNames: ['Bo'] }] }), 200);
    const players = [{ key: 'ana', new: true }, { key: 'bo', new: true }];
    const r = await olive.client.post(`/imports/${id}/merge`, { newClubName: 'Old phone club', players });
    expectStatus(r, 409, 'a second one waiting');
    assert.equal(r.json.error, 'club_waiting');
    await h.settle();
    const toBoss = () => h.outbox.messages.filter((m) => m.kind === 'club-waiting' && m.to === 'boss@example.com').length;
    assert.equal(toBoss(), 1, 'the first one');
    expectStatus(await boss.client.post(`/admin/spaces/${first.id}/ratings`, { mode: 'counted' }), 200);
    const ok = await olive.client.post(`/imports/${id}/merge`, { newClubName: 'Old phone club', players });
    expectStatus(ok, 200, 'merged into a new Club');
    await h.settle();
    assert.equal(toBoss(), 2, 'the one the import made');
  });
});

describe('⏳ every super manager hears of a Club waiting for approval', () => {
  beforeEach(() => {
    h = productionHarness();
  });

  it('once, when it is made: its № and the way to 🌐 All Clubs, never its name; a Club that counts at once sends nothing', async () => {
    const boss = await siteManagerPerson(h);
    const second = await person(h, 'second.boss@example.com', 'Second Boss');
    // (a named super manager whose rights are on: their password set with "Forgot password")
    expectStatus(await boss.client.post('/admin/super-managers', { email: second.user.email }), 202);
    await h.client().post('/password/forgot', { email: second.user.email });
    await h.settle();
    expectStatus(await h.client().post('/password/reset', { token: h.tokenFromEmail(second.user.email, 'reset-password'), password: GOOD_PASSWORD }), 200);
    const olive = await person(h, undefined, 'Olive Owner');
    await managerOfBossClub(boss, olive);
    await h.settle();
    assert.equal(h.outbox.messages.filter((m) => m.kind === 'club-waiting').length, 0, "the super manager's own Club counts at once");
    const club = await createSpace(olive.client, 'Totally Real Club - call 1-800-555-0199');
    await h.settle();
    const sent = h.outbox.messages.filter((m) => m.kind === 'club-waiting');
    // (the ADMIN_EMAILS addresses - the harness has two - and the named one whose rights are on: as manager requests)
    assert.deepEqual(sent.map((m) => m.to).sort(), ['boss@example.com', 'second.boss@example.com', 'someone@elsewhere.example']);
    const serial = (await olive.client.get(`/spaces/${club.id}`)).json.space.serial;
    for (const m of sent) {
      assert.equal(m.link, 'https://poolmastercounter.com/manage#allCard');
      assert.ok(m.text.includes(`№ ${serial}`), m.text);
      for (const typed of ['Totally Real', '1-800', 'Olive', olive.user.email]) assert.equal(m.text.includes(typed) || m.html.includes(typed), false, `"${typed}" in the email`);
    }
  });
});

describe('🚫 /admin › Accounts: Disable account / Enable, No new Clubs', () => {
  beforeEach(() => {
    h = productionHarness();
  });

  async function rafWorld() {
    const boss = await siteManagerPerson(h);
    const raf = await person(h, 'raf@example.com', 'Raf');
    await managerOfBossClub(boss, raf);
    const one = await createSpace(raf.client, 'Raf One');
    expectStatus(await boss.client.post(`/admin/spaces/${one.id}/ratings`, { mode: 'counted' }), 200);
    const two = await createSpace(raf.client, 'Raf Two');
    expectStatus(await boss.client.post(`/admin/spaces/${two.id}/ratings`, { mode: 'counted' }), 200);
    const out = await createSpace(raf.client, 'Raf Out');
    expectStatus(await boss.client.post(`/admin/spaces/${out.id}/ratings`, { mode: 'excluded' }), 200);
    return { boss, raf, clubs: [one.id, two.id], out: out.id };
  }

  it('disable: signed out everywhere, every sign-in answered as a wrong password, their counted Clubs ⏳ - audited', async () => {
    const { boss, raf, clubs, out } = await rafWorld();
    const device = new SoftAuthenticator({ synced: true });
    expectStatus((await addPasskey(raf.client, device, GOOD_PASSWORD)).verify, 201, 'a passkey');
    const other = h.client();
    expectStatus(await other.post('/login', { email: raf.user.email, password: GOOD_PASSWORD }), 200, 'a second browser');
    // (a reset link asked for before: it dies with the account)
    await h.client().post('/password/forgot', { email: raf.user.email });
    await h.settle();
    const resetToken = h.tokenFromEmail(raf.user.email, 'reset-password');
    const row = (await boss.client.get('/admin/accounts?q=raf@')).json.accounts[0];
    assert.equal(row.countedClubs, 2, 'what the confirmation counts');

    const r = await boss.client.post(`/admin/accounts/${raf.user.id}/disable`, {});
    expectStatus(r, 200, 'disable');
    assert.equal(r.json.clubsWaiting, 2);
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?1', raf.user.id), 0);
    expectStatus(await raf.client.get('/me'), 401, 'the first browser');
    expectStatus(await other.get('/spaces'), 401, 'the second');
    const wrong = await h.client().post('/login', { email: raf.user.email, password: 'not the password at all' });
    const right = await h.client().post('/login', { email: raf.user.email, password: GOOD_PASSWORD });
    expectStatus(right, 401, 'the right password');
    assert.deepEqual(right.json, wrong.json, 'the same answer as a wrong password');
    const pk = await passkeySignIn(h.client(), device);
    expectStatus(pk, 401, 'the passkey');
    assert.equal(pk.json.error, 'passkey_failed');
    const reset = await h.client().post('/password/reset', { token: resetToken, password: 'a brand new pass phrase' });
    expectStatus(reset, 400, 'the reset link');
    assert.equal(reset.json.error, 'invalid_token');
    await h.client().post('/password/forgot', { email: raf.user.email });
    await h.settle();
    assert.equal(h.tokenFromEmail(raf.user.email, 'reset-password'), resetToken, 'no new link for a disabled account');
    for (const id of clubs) assert.equal(await modeOf(id), 'pending');
    assert.equal(await modeOf(out), 'excluded', 'a left-out one stays left out');
    const ev = await h.db.prepare("SELECT actor_user_id, target_user_id, via_site_manager, detail, space_id FROM space_events WHERE type = 'account_disabled'").first<any>();
    assert.deepEqual({ ...ev }, { actor_user_id: boss.user.id, target_user_id: raf.user.id, via_site_manager: 1, detail: '2', space_id: null });
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_events WHERE type = 'space_ratings_changed' AND detail = 'counted->pending'"), 2);
    assert.equal((await boss.client.get('/admin/accounts?q=raf@')).json.accounts[0].disabled, true);
  });

  it('enable: they sign in again - their Clubs stay ⏳ until a super manager approves each one', async () => {
    const { boss, raf, clubs } = await rafWorld();
    expectStatus(await boss.client.post(`/admin/accounts/${raf.user.id}/disable`, {}), 200);
    const r = await boss.client.post(`/admin/accounts/${raf.user.id}/enable`, {});
    expectStatus(r, 200);
    assert.equal(r.json.disabled, false);
    expectStatus(await h.client().post('/login', { email: raf.user.email, password: GOOD_PASSWORD }), 200, 'signs in');
    for (const id of clubs) assert.equal(await modeOf(id), 'pending');
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_events WHERE type = 'account_enabled' AND target_user_id = ?1", raf.user.id), 1);
  });

  it("never yourself, never a super manager (ADMIN_EMAILS or named); only super managers; an unknown account 404", async () => {
    const { boss, raf } = await rafWorld();
    const self = await boss.client.post(`/admin/accounts/${boss.user.id}/disable`, {});
    expectStatus(self, 403, 'yourself');
    assert.equal(self.json.error, 'cannot_disable');
    expectStatus(await boss.client.post('/admin/super-managers', { email: raf.user.email }), 202);
    const named = await boss.client.post(`/admin/accounts/${raf.user.id}/disable`, {});
    expectStatus(named, 403, 'a named super manager');
    assert.equal(named.json.error, 'cannot_disable');
    const olive = await person(h, undefined, 'Olive');
    expectStatus(await olive.client.post(`/admin/accounts/${boss.user.id}/disable`, {}), 403, 'not a super manager');
    expectStatus(await olive.client.post(`/admin/accounts/${olive.user.id}/no-new-clubs`, { on: false }), 403, 'not a super manager');
    expectStatus(await boss.client.post('/admin/accounts/00000000-0000-4000-8000-000000000000/disable', {}), 404);
    expectStatus(await boss.client.post(`/admin/accounts/${olive.user.id}/disable`, { reason: 'x' }), 400, 'an unexpected field');
  });

  it('🚫 No new Clubs: creating one answers 403 cannot_create_club whatever else they are - and back', async () => {
    h.close();
    h = spaceHarness({ env: { CLUB_CREATION: 'anyone', NEW_CLUB_RATINGS: 'approval' } });
    const boss = await siteManagerPerson(h);
    const raf = await person(h, 'raf@example.com', 'Raf');
    const on = await boss.client.post(`/admin/accounts/${raf.user.id}/no-new-clubs`, { on: true });
    expectStatus(on, 200);
    assert.equal(on.json.noNewClubs, true);
    const r = await raf.client.post('/spaces', { name: 'Mine' });
    expectStatus(r, 403, 'CLUB_CREATION anyone, but no new Clubs');
    assert.equal(r.json.error, 'cannot_create_club');
    assert.equal((await raf.client.get('/spaces')).json.canCreateClub, false);
    assert.equal((await boss.client.get('/admin/accounts?q=raf@')).json.accounts[0].noNewClubs, true);
    assert.equal((await boss.client.get(`/admin/accounts/${raf.user.id}`)).json.account.noNewClubs, true);
    expectStatus(await boss.client.post(`/admin/accounts/${raf.user.id}/no-new-clubs`, { on: 'yes' }), 400, 'on is a boolean');
    expectStatus(await boss.client.post(`/admin/accounts/${raf.user.id}/no-new-clubs`, { on: false }), 200);
    expectStatus(await raf.client.post('/spaces', { name: 'Mine' }), 201, 'allowed again');
    assert.deepEqual(
      (await h.db.prepare("SELECT type FROM space_events WHERE type LIKE 'account_%' ORDER BY id").all<{ type: string }>()).results.map((x) => x.type),
      ['account_no_new_clubs', 'account_new_clubs_allowed'],
    );
  });
});

describe('🚪 New members by code need approval, and 🔔 the managers hear who came in', () => {
  beforeEach(() => {
    h = spaceHarness();
  });

  it('off by default: in at once, as before - and the owner and managers see who did, until they mark it seen', async () => {
    const w = await world(h);
    const view = (await w.owner.client.get(`/spaces/${w.spaceId}`)).json.space;
    assert.equal(view.joinApproval, false);
    // (the world's player and manager came in by the code a moment ago)
    assert.deepEqual(view.joinNotices.map((n: any) => [n.how, n.email]).sort(), [['joined', w.manager.user.email], ['joined', w.player.user.email]].sort());
    const fresh = await person(h, undefined, 'Fay Fresh');
    expectStatus(await fresh.client.post('/spaces/join', { inviteCode: w.inviteCode }), 200, 'in at once');
    const mine = (await w.owner.client.get('/spaces')).json.spaces.find((s: any) => s.id === w.spaceId);
    assert.equal(mine.newJoins, 3);
    const managers = (await w.manager.client.get(`/spaces/${w.spaceId}`)).json.space.joinNotices;
    assert.deepEqual(managers.map((n: any) => n.name).sort(), ['Fay Fresh', 'Pat Player'], "a manager's notice: never their own coming in");
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/joins/seen`, {}), 200);
    assert.deepEqual((await w.owner.client.get(`/spaces/${w.spaceId}`)).json.space.joinNotices, []);
    assert.equal((await w.owner.client.get('/spaces')).json.spaces.find((s: any) => s.id === w.spaceId).newJoins, 0);
    assert.equal((await w.manager.client.get(`/spaces/${w.spaceId}`)).json.space.joinNotices.length, 2, "the manager's own seen mark");
    // (a player sees none of it; past 7 days it's gone by itself)
    const pv = (await w.player.client.get(`/spaces/${w.spaceId}`)).json.space;
    assert.equal(pv.joinNotices, undefined);
    assert.equal(pv.joinApproval, undefined);
    assert.equal((await w.player.client.get('/spaces')).json.spaces.find((s: any) => s.id === w.spaceId).newJoins, undefined);
    expectStatus(await w.player.client.post(`/spaces/${w.spaceId}/joins/seen`, {}), 403);
    h.advance(7 * DAY + 1);
    assert.deepEqual((await w.manager.client.get(`/spaces/${w.spaceId}`)).json.space.joinNotices, []);
    await h.settle();
    assert.equal(h.outbox.messages.some((m) => m.kind === 'manager-request' && /join/i.test(m.subject)), false, 'no email for it');
  });

  it('on: the code makes a join request ("waiting") the managers approve or deny as any other; off again: in at once', async () => {
    const w = await world(h);
    expectStatus(await w.player.client.post(`/spaces/${w.spaceId}/join-approval`, { on: true }), 403, 'a player');
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/join-approval`, { on: 'yes' }), 400, 'on is a boolean');
    const on = await w.manager.client.post(`/spaces/${w.spaceId}/join-approval`, { on: true });
    expectStatus(on, 200, 'a manager switches it on');
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}`)).json.space.joinApproval, true);
    const asker = await person(h, undefined, 'Ash Asker');
    const r = await asker.client.post('/spaces/join', { inviteCode: w.inviteCode });
    expectStatus(r, 202, 'asks');
    assert.equal(r.json.waiting, true);
    assert.deepEqual({ kind: r.json.request.kind, status: r.json.request.status, spaceName: r.json.request.spaceName }, { kind: 'join', status: 'pending', spaceName: SPACE_NAME });
    assert.equal(r.json.space, undefined, 'not in it: no space');
    assert.equal(await roleIn(h, w.spaceId, asker.user.id), null);
    expectStatus(await asker.client.get(`/spaces/${w.spaceId}`), 404, 'they see nothing of it yet');
    expectStatus(await asker.client.post('/spaces/join', { inviteCode: w.inviteCode, as: 'manager' }), 202, 'again, as a manager: the same join request');
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_requests WHERE user_id = ?1 AND status = 'pending'", asker.user.id), 1);
    const view = (await w.owner.client.get(`/spaces/${w.spaceId}`)).json.space;
    const req = view.requests.find((x: any) => x.user.id === asker.user.id);
    assert.equal(req.kind, 'join');
    assert.equal(req.canDecide, true);
    assert.deepEqual(view.joinNotices.filter((n: any) => n.userId === asker.user.id).map((n: any) => n.how), ['asked']);
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/requests/${req.id}/approve`, {}), 200, 'approved by a manager');
    assert.equal(await roleIn(h, w.spaceId, asker.user.id), 'player');

    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/join-approval`, { on: false }), 200);
    const later = await person(h);
    expectStatus(await later.client.post('/spaces/join', { inviteCode: w.inviteCode }), 200, 'in at once again');
    assert.deepEqual(
      (await h.db.prepare("SELECT detail FROM space_events WHERE type = 'join_approval_changed' ORDER BY id").all<{ detail: string }>()).results.map((x) => x.detail),
      ['on', 'off'],
    );
  });

  it('on: someone removed since the code was made gets the wrong code\'s 404, not a request', async () => {
    const w = await world(h);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/remove`, {}), 204);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/join-approval`, { on: true }), 200);
    const r = await w.player.client.post('/spaces/join', { inviteCode: w.inviteCode });
    expectStatus(r, 404);
    assert.equal(r.json.field, 'inviteCode');
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_requests WHERE user_id = ?1 AND status = 'pending'", w.player.user.id), 0);
  });
});
