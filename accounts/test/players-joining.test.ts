// 🎱 Players and joining (2026-12-09, the signed-in night test, the owner's E4-E8): "Ask to be a game starter", a game
// starter asking to be a manager, the invitation and request emails that say the Club's number, the role and what to do
// (never a name someone else typed), "Your request is waiting" after a reload, "ask a manager" for a member off the
// roster, the player page's "(left)", /admin's roster-only Clubs and 👥 Every player's filters, and "Club" in errors.
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { applyMigrations, MIGRATIONS_DIR, openDatabase } from '../src/node/sqlite.ts';
import { greeting, managerRequestEmail, spaceInviteEmail } from '../src/email.ts';
import type { Harness } from './helpers.ts';
import { addPlayer } from './club-helpers.ts';
import { ADMIN_EMAIL, count, createSpace, expectStatus, joinVia, person, roleIn, spaceHarness, SPACE_NAME, world, type Person, type World } from './space-helpers.ts';

let h: Harness;
beforeEach(() => {
  h = spaceHarness();
});
afterEach(() => {
  h.close();
});

const ask = (p: Person, spaceId: string, body: Record<string, unknown> = {}) => p.client.post(`/spaces/${spaceId}/request-manager`, body);

/** world() plus a fourth member the owner made a 🎱 game starter. */
async function startersWorld(): Promise<World & { starter: Person }> {
  const w = await world(h);
  const starter = await person(h, undefined, 'Stella Starter');
  await joinVia(w.owner.client, starter.client, w.spaceId, w.inviteCode);
  expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${starter.user.id}/role`, { role: 'starter' }), 200, 'make a game starter');
  return { ...w, starter };
}

describe('🎱 "Ask to be a game starter" (E5.1)', () => {
  it("a player asks; the owner's and the managers' views list it as theirs to answer; a manager approves - a game starter, the owner emailed", async () => {
    const w = await world(h);
    const r = await ask(w.player, w.spaceId, { kind: 'starter' });
    expectStatus(r, 202, 'ask');
    assert.equal(r.json.request.kind, 'starter');
    assert.equal(r.json.request.spaceName, SPACE_NAME);
    for (const [who, label] of [[w.owner, 'owner'], [w.manager, 'manager']] as const) {
      const view = (await who.client.get(`/spaces/${w.spaceId}`)).json.space;
      const rq = view.requests.find((x: any) => x.id === r.json.request.id);
      assert.equal(rq.kind, 'starter', label);
      assert.equal(rq.canDecide, true, label);
    }
    await h.settle();
    h.outbox.messages.length = 0;
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/requests/${r.json.request.id}/approve`, {}), 200, 'approve');
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'starter');
    await h.settle();
    // (a manager named a game starter: the owner hears of it, as for every other way - the Club's number only)
    const notice = h.outbox.latest(w.owner.user.email, 'starter-named');
    assert.ok(notice, 'the owner is emailed');
    assert.match(notice.text, /C-000001/);
    assert.equal(notice.text.includes(SPACE_NAME), false);
    const ev = await h.db.prepare("SELECT detail FROM space_events WHERE type = 'request_approved' ORDER BY id DESC").first<{ detail: string }>();
    assert.equal(ev?.detail, 'starter');
  });

  it('the owner approving sends no "game starter named" email; a deny leaves them a player', async () => {
    const w = await world(h);
    const first = await ask(w.player, w.spaceId, { kind: 'starter' });
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/requests/${first.json.request.id}/deny`, {}), 200, 'deny');
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'player');
    const again = await ask(w.player, w.spaceId, { kind: 'starter' });
    expectStatus(again, 202, 'ask again');
    assert.notEqual(again.json.request.id, first.json.request.id);
    await h.settle();
    h.outbox.messages.length = 0;
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/requests/${again.json.request.id}/approve`, {}), 200, 'approve');
    await h.settle();
    assert.equal(h.outbox.messages.some((m) => m.kind === 'starter-named'), false);
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'starter');
  });

  it('asking twice gives the same pending request; nobody answers their own; a game starter can\'t ask to be one again', async () => {
    const w = await startersWorld();
    const a = await ask(w.player, w.spaceId, { kind: 'starter' });
    const b = await ask(w.player, w.spaceId, { kind: 'starter' });
    assert.equal(a.json.request.id, b.json.request.id);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_requests WHERE kind = 'starter' AND status = 'pending'"), 1);
    const own = await w.starter.client.post(`/spaces/${w.spaceId}/requests/${a.json.request.id}/approve`, {});
    expectStatus(own, 403, 'a game starter answering');
    const again = await ask(w.starter, w.spaceId, { kind: 'starter' });
    expectStatus(again, 409, 'a game starter asking to be one');
    assert.equal(again.json.error, 'already_member');
    for (const who of [w.owner, w.manager]) {
      const r = await ask(who, w.spaceId, { kind: 'starter' });
      expectStatus(r, 409, 'an admin asking');
      assert.equal(r.json.error, 'already_member');
    }
    expectStatus(await ask(w.outsider, w.spaceId, { kind: 'starter' }), 404, 'not a member');
  });

  it('refuses another kind, and any other field', async () => {
    const w = await world(h);
    for (const body of [{ kind: 'owner' }, { kind: 'join' }, { kind: 42 }, { kind: 'starter', role: 'manager' }]) {
      const r = await ask(w.player, w.spaceId, body);
      expectStatus(r, 400, JSON.stringify(body));
    }
  });

  it('a manager request approved closes a pending game starter request', async () => {
    const w = await world(h);
    const s = await ask(w.player, w.spaceId, { kind: 'starter' });
    const m = await ask(w.player, w.spaceId, { kind: 'manager' });
    expectStatus(m, 202);
    assert.equal(m.json.request.kind, 'manager');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/requests/${m.json.request.id}/approve`, {}), 200);
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'manager');
    const row = await h.db.prepare('SELECT status FROM space_requests WHERE id = ?1').bind(s.json.request.id).first<{ status: string }>();
    assert.equal(row?.status, 'superseded');
  });
});

describe('🎱 a game starter asks to be a manager (E5.2)', () => {
  it('202 - no more "You already manage this Club"; the owner approves; a manager may not', async () => {
    const w = await startersWorld();
    const r = await ask(w.starter, w.spaceId);
    expectStatus(r, 202, 'a game starter asks');
    assert.equal(r.json.request.kind, 'manager');
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/requests/${r.json.request.id}/approve`, {}), 403, 'a manager answering a manager request');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/requests/${r.json.request.id}/approve`, {}), 200, 'the owner');
    assert.equal(await roleIn(h, w.spaceId, w.starter.user.id), 'manager');
    expectStatus(await ask(w.manager, w.spaceId), 409, 'a manager asking');
  });
});

describe('"Your request is waiting" after a reload; "ask a manager" (E7, E6.2)', () => {
  it("the Club's view tells me my own pending requests (and only mine), gone once taken back", async () => {
    const w = await world(h);
    const r = await ask(w.player, w.spaceId, { kind: 'starter' });
    const mine = (await w.player.client.get(`/spaces/${w.spaceId}`)).json.space.me;
    assert.deepEqual(mine.requests.map((x: any) => [x.id, x.kind]), [[r.json.request.id, 'starter']]);
    const theirs = (await w.manager.client.get(`/spaces/${w.spaceId}`)).json.space.me;
    assert.deepEqual(theirs.requests, []);
    expectStatus(await w.player.client.post(`/spaces/requests/${r.json.request.id}/cancel`, {}), 200, 'take it back');
    assert.deepEqual((await w.player.client.get(`/spaces/${w.spaceId}`)).json.space.me.requests, []);
    // (a super manager who isn't a member: no "me" requests, no roster answer)
    const site = (await w.admin.client.get(`/spaces/${w.spaceId}`)).json.space.me;
    assert.equal(site.requests, undefined);
    assert.equal(site.onRoster, undefined);
  });

  it("onRoster: false for a member off the player list; true once their player (or their linked roster name) is on it, false again once taken off", async () => {
    const w = await world(h);
    const onRoster = async () => (await w.player.client.get(`/spaces/${w.spaceId}`)).json.space.me.onRoster;
    assert.equal(await onRoster(), false);
    const pat = await addPlayer(w.owner.client, w.spaceId, 'Pat');
    assert.equal(await onRoster(), false, 'a name only');
    await h.db.prepare('UPDATE players SET user_id = ?1 WHERE id = ?2').bind(w.player.user.id, pat).run();
    assert.equal(await onRoster(), true, 'my player');
    await h.db.prepare('UPDATE club_players SET active = 0 WHERE player_id = ?1').bind(pat).run();
    assert.equal(await onRoster(), false, 'taken off');
    // (the roster name my membership is linked to)
    await addPlayer(w.owner.client, w.spaceId, 'Patty');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/player`, { playerName: 'Patty' }), 200, 'link the membership');
    assert.equal(await onRoster(), true, 'my linked roster name');
  });
});

describe('✉️ the invitation email (E4.1 - the anti-phishing rule kept)', () => {
  it("says the Club's number, the role in our words, who invited (their role, not their name) and what to do; greets an account by its own name", async () => {
    const w = await world(h);
    const known = await person(h, 'kim@example.com', 'Kim Known');
    const S = `/spaces/${w.spaceId}/invites`;
    expectStatus(await w.owner.client.post(S, { email: 'nobody@example.com' }), 202);
    expectStatus(await w.owner.client.post(S, { email: known.user.email, role: 'starter' }), 202);
    expectStatus(await w.owner.client.post(S, { email: 'mgr@example.com', role: 'manager' }), 202);
    expectStatus(await w.manager.client.post(S, { email: 'frommanager@example.com', playerName: 'Fred' }), 202);
    await h.settle();
    const player = h.outbox.latest('nobody@example.com', 'space-invite')!;
    assert.match(player.subject, /Club № C-000001/);
    assert.match(player.text, /^Hello,/);
    assert.match(player.text, /The owner of Club № C-000001/);
    assert.match(player.text, /as a player/);
    assert.match(player.text, /you're in as soon as you sign in/);
    const starter = h.outbox.latest(known.user.email, 'space-invite')!;
    assert.match(starter.text, /^Hello Kim Known,/);
    assert.match(starter.text, /as a 🎱 game starter: you'll start and score its games/);
    assert.match(starter.text, /press Accept under "Invitations for you" on Manage Clubs/);
    const manager = h.outbox.latest('mgr@example.com', 'space-invite')!;
    assert.match(manager.text, /as a manager/);
    assert.match(manager.text, /press Accept/);
    const byManager = h.outbox.latest('frommanager@example.com', 'space-invite')!;
    assert.match(byManager.text, /A manager of Club № C-000001/);
    for (const mail of [player, starter, manager, byManager]) {
      for (const typed of [SPACE_NAME, 'Olive Owner', 'Manny Manager', w.owner.user.email, w.manager.user.email, 'Fred', w.inviteCode]) {
        assert.equal(mail.text.includes(typed) || mail.html.includes(typed) || mail.subject.includes(typed), false, `${mail.to}: ${typed}`);
      }
      assert.equal(mail.link, 'https://poolmastercounter.com/manage');
    }
  });

  it('an unconfirmed account at that address is greeted "Hello," - its name may be anyone\'s', async () => {
    const w = await world(h);
    const { user } = await h.signup('stranger@example.com', undefined, 'URGENT call 555-0199');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: user.email }), 202);
    await h.settle();
    const mail = h.outbox.latest(user.email, 'space-invite')!;
    assert.match(mail.text, /^Hello,/);
    assert.equal(mail.text.includes('URGENT'), false);
  });

  it('greeting(): only what can be in a greeting, at most 60 characters', () => {
    assert.equal(greeting(null), 'Hello,');
    assert.equal(greeting('  '), 'Hello,');
    assert.equal(greeting('Zoe‮ evil\u0007'), 'Hello Zoe evil,');
    assert.equal(greeting('x'.repeat(80)), `Hello ${'x'.repeat(60)},`);
    assert.equal(spaceInviteEmail('a@b.example', 'https://x.example/manage').text.startsWith('Hello,'), true);
    assert.match(managerRequestEmail('a@b.example', 'https://x.example/manage', false, { serial: 'C-000009', kind: 'starter' }).text, /A member of your Club № C-000009 .* 🎱 game starter/);
  });
});

describe('✉️ the request email (E4.1)', () => {
  it("a manager request: the Club's number, each recipient greeted by their own name, still no requester's name", async () => {
    const w = await world(h);
    await h.settle();
    h.outbox.messages.length = 0;
    const asker = await person(h, undefined, 'Al Asker');
    await joinVia(w.owner.client, asker.client, w.spaceId, w.inviteCode);
    expectStatus(await ask(asker, w.spaceId), 202);
    await h.settle();
    const toOwner = h.outbox.latest(w.owner.user.email, 'manager-request')!;
    const toAdmin = h.outbox.latest(ADMIN_EMAIL, 'manager-request')!;
    assert.match(toOwner.text, /^Hello Olive Owner,/);
    assert.match(toOwner.text, /your Club № C-000001/);
    assert.match(toAdmin.text, /^Hello The Boss,/);
    assert.match(toAdmin.subject, /C-000001/);
    for (const mail of [toOwner, toAdmin]) {
      for (const typed of [SPACE_NAME, 'Al Asker', asker.user.email]) assert.equal(mail.text.includes(typed) || mail.html.includes(typed), false, typed);
    }
  });

  it('a game starter request emails the owner only (not the super managers)', async () => {
    const w = await world(h);
    await h.settle();
    h.outbox.messages.length = 0;
    expectStatus(await ask(w.player, w.spaceId, { kind: 'starter' }), 202);
    await h.settle();
    const toOwner = h.outbox.latest(w.owner.user.email, 'manager-request')!;
    assert.ok(toOwner);
    assert.match(toOwner.subject, /game starter request/);
    assert.match(toOwner.text, /so can its managers/);
    assert.equal(h.outbox.latest(ADMIN_EMAIL, 'manager-request'), undefined);
  });
});

describe('🎉 joining, leaving and the player page (E4.2, E6.2)', () => {
  it('GET /spaces says when I came in (joinedAt) - kept when my role changes', async () => {
    const w = await world(h);
    const before = (await w.player.client.get('/spaces')).json.spaces[0];
    assert.equal(typeof before.joinedAt, 'number');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/role`, { role: 'starter' }), 200);
    const after = (await w.player.client.get('/spaces')).json.spaces[0];
    assert.equal(after.joinedAt, before.joinedAt);
    assert.equal(after.role, 'starter');
  });

  it('my player page: each Club says whether I\'m a member, and the one I left says so; its `active` says "(not on the roster)"', async () => {
    const w = await world(h);
    const other = await person(h, undefined, 'Other Owner');
    const bar = await createSpace(other.client, 'Bar Club');
    expectStatus(await w.player.client.post('/spaces/join', { inviteCode: bar.inviteCode }), 200);
    const pat = await addPlayer(w.owner.client, w.spaceId, 'Pat');
    await h.db.prepare('UPDATE players SET user_id = ?1 WHERE id = ?2').bind(w.player.user.id, pat).run();
    // (Pat on the bar's roster too - put there straight, as an accepted place: A6's consent isn't what's tested here)
    await h.db
      .prepare("INSERT INTO club_players (space_id, player_id, name, name_key, active, added_at, updated_at) VALUES (?1, ?2, 'Pat', 'pat', 1, ?3, ?3)")
      .bind(bar.id, pat, h.now)
      .run();
    expectStatus(await w.player.client.post(`/spaces/${bar.id}/leave`, {}), 204, 'leave the bar');
    await h.db.prepare('UPDATE club_players SET active = 0 WHERE space_id = ?1 AND player_id = ?2').bind(w.spaceId, pat).run();
    const me = await w.player.client.get('/players/me');
    expectStatus(me, 200);
    const byId = new Map<string, any>(me.json.player.clubs.map((c: any) => [c.id, c]));
    assert.deepEqual([byId.get(w.spaceId).member, byId.get(w.spaceId).left, byId.get(w.spaceId).active], [true, false, false]);
    assert.deepEqual([byId.get(bar.id).member, byId.get(bar.id).left, byId.get(bar.id).active], [false, true, true]);
    // (the same on the history the board's player page reads - and only for my own player)
    const hist = await w.player.client.get(`/players/${pat}/history`);
    assert.equal(hist.json.player.clubs.find((c: any) => c.id === bar.id).left, true);
    const theirs = await w.owner.client.get(`/players/${pat}/history`);
    assert.equal(theirs.json.player.clubs.every((c: any) => c.left === undefined && c.member === undefined), true);
  });
});

describe('🛡 the super admin (E8.2, E8.3, E8.6)', () => {
  it('/admin › Accounts › Their Clubs also lists the Clubs their linked player only plays in', async () => {
    const w = await world(h);
    const other = await person(h, undefined, 'Other Owner');
    const bar = await createSpace(other.client, 'Bar Club');
    const pat = await addPlayer(other.client, bar.id, 'Patricia');
    await h.db.prepare('UPDATE players SET user_id = ?1 WHERE id = ?2').bind(w.player.user.id, pat).run();
    const r = await w.admin.client.get(`/admin/accounts/${w.player.user.id}`);
    expectStatus(r, 200);
    assert.deepEqual(r.json.spaces.map((s: any) => s.id), [w.spaceId]);
    assert.deepEqual(r.json.rosterOnly.map((s: any) => [s.id, s.playerName, s.active, s.serial]), [[bar.id, 'Patricia', true, 'C-000002']]);
    expectStatus(await w.owner.client.get(`/admin/accounts/${w.player.user.id}`), 403, 'not a super manager');
  });

  it('👥 Every player: who added each one and when; filters by Club, no contact, no games, the last 24 h', async () => {
    const w = await world(h);
    const other = await person(h, undefined, 'Other Owner');
    const bar = await createSpace(other.client, 'Bar Club');
    await addPlayer(w.owner.client, w.spaceId, 'Ann', { email: 'ann@example.com' });
    await addPlayer(w.owner.client, w.spaceId, 'Ben');
    await addPlayer(other.client, bar.id, 'Cy');
    await h.db.prepare("UPDATE players SET created_at = created_at - ?1 WHERE display_name = 'Ben'").bind(3 * 86_400_000).run();
    const names = async (q: string) => {
      const r = await w.admin.client.get(`/admin/players${q}`);
      expectStatus(r, 200, q);
      return r.json.players.map((p: any) => p.name).sort();
    };
    assert.deepEqual(await names(''), ['Ann', 'Ben', 'Cy']);
    const all = (await w.admin.client.get('/admin/players')).json.players;
    const ann = all.find((p: any) => p.name === 'Ann');
    assert.equal(ann.addedBy, 'Olive Owner');
    assert.equal(typeof ann.addedAt, 'number');
    assert.equal(ann.hasAccount, false);
    assert.equal(ann.games, 0);
    assert.deepEqual(await names(`?club=${bar.id}`), ['Cy']);
    assert.deepEqual(await names('?noContact=1'), ['Ben', 'Cy']);
    assert.deepEqual(await names('?noGames=1'), ['Ann', 'Ben', 'Cy']);
    assert.deepEqual(await names('?recent=1'), ['Ann', 'Cy']);
    assert.deepEqual(await names(`?club=${w.spaceId}&noContact=1`), ['Ben']);
    assert.deepEqual(await names('?club=not-a-club'), ['Ann', 'Ben', 'Cy'], 'a malformed Club is no filter');
  });

  it('errors say "Club", not "session"', async () => {
    const w = await world(h);
    const r = await w.outsider.client.get(`/spaces/${w.spaceId}`);
    expectStatus(r, 404);
    assert.match(r.json.message, /no such Club/);
    assert.equal(/session/i.test(r.json.message), false);
  });
});

describe('migration 0019 keeps every request', () => {
  it("space_requests rebuilt with 'starter': its rows, statuses and indexes kept", () => {
    const dir = mkdtempSync(join(tmpdir(), 'pmc-0019-'));
    try {
      const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
      for (const f of files.filter((f) => f < '0019')) copyFileSync(join(MIGRATIONS_DIR, f), join(dir, f));
      const db = openDatabase(':memory:', dir);
      const now = 1_796_000_000_000;
      db.raw.exec(`INSERT INTO accounts (id, name, created_at, updated_at) VALUES ('a1', 'A', ${now}, ${now})`);
      for (const u of ['u1', 'u2', 'u3']) {
        db.raw.exec(`INSERT INTO users (id, account_id, email, password_hash, role, created_at, updated_at) VALUES ('${u}', 'a1', '${u}@example.com', 'x', 'owner', ${now}, ${now})`);
      }
      db.raw.exec(`INSERT INTO spaces (id, name, invite_code, created_at, updated_at) VALUES ('s1', 'Joe', 'CODE1', ${now}, ${now})`);
      db.raw.exec(`INSERT INTO space_requests (id, space_id, user_id, kind, status, created_at, decided_at, decided_by) VALUES
        ('r1', 's1', 'u1', 'join', 'approved', ${now}, ${now + 1}, 'u3'),
        ('r2', 's1', 'u2', 'manager', 'pending', ${now + 2}, NULL, NULL)`);
      assert.throws(() => db.raw.exec(`INSERT INTO space_requests (id, space_id, user_id, kind, created_at) VALUES ('r0', 's1', 'u1', 'starter', ${now})`));
      copyFileSync(join(MIGRATIONS_DIR, '0019_players_joining.sql'), join(dir, '0019_players_joining.sql'));
      assert.deepEqual(applyMigrations(db, dir), ['0019_players_joining.sql']);
      const rows = db.raw.prepare('SELECT id, kind, status, decided_by FROM space_requests ORDER BY id').all().map((r) => ({ ...r }));
      assert.deepEqual(rows, [
        { id: 'r1', kind: 'join', status: 'approved', decided_by: 'u3' },
        { id: 'r2', kind: 'manager', status: 'pending', decided_by: null },
      ]);
      db.raw.exec(`INSERT INTO space_requests (id, space_id, user_id, kind, created_at) VALUES ('r3', 's1', 'u2', 'starter', ${now})`);
      assert.throws(() => db.raw.exec(`INSERT INTO space_requests (id, space_id, user_id, kind, created_at) VALUES ('r4', 's1', 'u2', 'starter', ${now})`), /UNIQUE/, 'one pending per kind');
      assert.throws(() => db.raw.exec(`INSERT INTO space_requests (id, space_id, user_id, kind, created_at) VALUES ('r5', 's1', 'u2', 'owner', ${now})`), /CHECK/);
      const indexes = db.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'space_requests' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);
      assert.deepEqual(indexes, ['space_requests_kind', 'space_requests_one_pending', 'space_requests_space', 'space_requests_user']);
      assert.equal(db.raw.prepare('PRAGMA foreign_key_check').all().length, 0);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
