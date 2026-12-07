// Getting into a session, 2026-12-07 (the owner: "with an invite code, someone should be able to join right away
// ... we need a button to request an invitation from the manager, with an input for his email, and the name of
// the new player. the email should have a direct link for the manager to click, that would add this player to
// the session. the same email should not be sendable more than 3 times so we avoid DOS and spam attack ... in the
// session management, the manager should be able to add directly players from the contact list to the session"):
// joining with the code at once, "request an invitation" (the same answer for every address, the link, its
// limits), and email invitations that become memberships - linked to a roster name - when the address signs in.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { sha256Hex } from '../src/crypto.ts';
import { inviteRequestEmailHash, removeMember } from '../src/space-store.ts';
import type { Harness, Reply } from './helpers.ts';
import {
  count,
  createSpace,
  expectStatus,
  joinVia,
  legacyJoinRequest,
  person,
  roleIn,
  SPACE_NAME,
  spaceHarness,
  world,
  type Person,
} from './space-helpers.ts';

const DAY = 24 * 60 * 60 * 1000;

let h: Harness;
beforeEach(() => {
  h = spaceHarness();
});
afterEach(() => {
  h.close();
});

/** The token in the newest "a player asks to join" email to `to`, or null. */
function requestToken(to: string): string | null {
  const mail = h.outbox.latest(to, 'invite-request');
  return mail ? new URL(mail.link).searchParams.get('request') : null;
}

async function ask(who: Person, managerEmail: string, playerName = 'Rack Attack'): Promise<Reply> {
  return who.client.post('/spaces/invite-requests', { managerEmail, playerName });
}

describe('joining with the invite code', () => {
  it('makes the caller a player at once and answers the space and their role - the same again for a member', async () => {
    const w = await world(h);
    const u = await person(h);
    const r = await u.client.post('/spaces/join', { inviteCode: w.inviteCode.toLowerCase().replace(/-/g, ' ') });
    expectStatus(r, 200, 'join');
    assert.deepEqual(Object.keys(r.json).sort(), ['role', 'space']);
    assert.equal(r.json.role, 'player');
    assert.deepEqual(Object.keys(r.json.space).sort(), ['createdAt', 'docCount', 'id', 'memberCount', 'name', 'playerName', 'role', 'seq', 'sizeBytes', 'updatedAt']);
    assert.equal(r.json.space.id, w.spaceId);
    assert.equal(r.json.space.name, SPACE_NAME);
    assert.equal(r.json.space.memberCount, 4);
    assert.equal(await roleIn(h, w.spaceId, u.user.id), 'player');
    // a player's view: the data, not the people
    const view = (await u.client.get(`/spaces/${w.spaceId}`)).json.space;
    assert.equal(view.role, 'player');
    assert.equal(view.members, undefined);
    assert.equal(view.inviteCode, undefined);
    // again, and for the owner: the same answer, nothing changed
    const again = await u.client.post('/spaces/join', { inviteCode: w.inviteCode });
    assert.deepEqual(again.json, r.json);
    const owner = await w.owner.client.post('/spaces/join', { inviteCode: w.inviteCode });
    expectStatus(owner, 200);
    assert.equal(owner.json.role, 'owner');
    // (the world's player and manager - in with the code before their request was approved - and u)
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_events WHERE type = 'member_joined'"), 3);
    const event = await h.db.prepare("SELECT * FROM space_events WHERE type = 'member_joined' ORDER BY id DESC").first<any>();
    assert.equal(event.actor_user_id, u.user.id);
    assert.equal(event.target_user_id, u.user.id);
    assert.equal(event.detail, 'code');
    assert.equal(event.space_id, w.spaceId);
  });

  it('asking to be a manager: in as a player now, the manager part waits for the owner', async () => {
    const w = await world(h);
    const u = await person(h);
    const r = await u.client.post('/spaces/join', { inviteCode: w.inviteCode, as: 'manager' });
    expectStatus(r, 202);
    assert.equal(r.json.role, 'player');
    assert.equal(r.json.request.kind, 'manager');
    assert.equal(r.json.request.status, 'pending');
    assert.equal(await roleIn(h, w.spaceId, u.user.id), 'player');
    // a manager can't answer it; the owner can
    assert.equal((await w.manager.client.post(`/spaces/${w.spaceId}/requests/${r.json.request.id}/approve`, {})).status, 403);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/requests/${r.json.request.id}/approve`, {}), 200);
    assert.equal(await roleIn(h, w.spaceId, u.user.id), 'manager');
    // the player's own request-manager still needs the owner too
    const p = await w.player.client.post(`/spaces/${w.spaceId}/request-manager`, {});
    expectStatus(p, 202);
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'player');
  });

  it("a wrong, old or deleted space's code lets nobody in - the same 404 - and every try counts", async () => {
    const w = await world(h);
    const u = await person(h);
    const wrong = await u.client.post('/spaces/join', { inviteCode: 'AAAAA-AAAAA-AAAAA-AAAAA' });
    const fresh = await w.owner.client.post(`/spaces/${w.spaceId}/invite-code`, {});
    const old = await u.client.post('/spaces/join', { inviteCode: w.inviteCode });
    const other = await person(h);
    const gone = await createSpace(other.client, 'Gone');
    expectStatus(await other.client.post(`/spaces/${gone.id}/delete`, {}), 200);
    const deleted = await u.client.post('/spaces/join', { inviteCode: gone.inviteCode });
    for (const r of [wrong, old, deleted]) {
      assert.equal(r.status, 404);
      assert.deepEqual(r.json, wrong.json);
    }
    assert.equal(await roleIn(h, w.spaceId, u.user.id), null);
    expectStatus(await u.client.post('/spaces/join', { inviteCode: fresh.json.inviteCode }), 200);
  });

  it('closes the caller\'s old pending join request there (made before joining was immediate)', async () => {
    const w = await world(h);
    const u = await person(h);
    const old = await legacyJoinRequest(h, w.spaceId, u.user.id);
    expectStatus(await u.client.post('/spaces/join', { inviteCode: w.inviteCode }), 200);
    assert.equal((await h.db.prepare('SELECT status FROM space_requests WHERE id = ?1').bind(old).first<any>()).status, 'superseded');
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}`)).json.space.requests.length, 0);
  });

  it('a full session lets nobody else in (409 limit_reached)', async () => {
    const w = await world(h);
    // (500 members: the world's 3 and 497 rows put straight in)
    for (let i = 0; i < 497; i++) {
      const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
      await h.db
        .prepare("INSERT INTO accounts (id, name, plan, created_at, updated_at) VALUES (?1, 'x', 'free', 0, 0)")
        .bind(id)
        .run();
      await h.db
        .prepare("INSERT INTO users (id, account_id, email, password_hash, role, created_at, updated_at) VALUES (?1, ?1, ?2, 'x', 'owner', 0, 0)")
        .bind(id, `filler${i}@example.com`)
        .run();
      await h.db
        .prepare("INSERT INTO space_members (space_id, user_id, role, created_at, updated_at) VALUES (?1, ?2, 'player', 0, 0)")
        .bind(w.spaceId, id)
        .run();
    }
    const u = await person(h);
    const r = await u.client.post('/spaces/join', { inviteCode: w.inviteCode });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'limit_reached');
    assert.equal(await roleIn(h, w.spaceId, u.user.id), null);
  });
});

describe('request an invitation (a manager\'s email, a player name)', () => {
  it('answers the same for a manager, an account that manages nothing and no account - and emails only the manager', async () => {
    const w = await world(h);
    const asker = await person(h, 'asker@example.com');
    const answers = [
      await ask(asker, w.owner.user.email),
      await ask(asker, w.player.user.email), // an account, a player only
      await ask(asker, 'nobody.here@example.com'), // no account
      await ask(asker, w.manager.user.email.toUpperCase()), // a manager, typed in capitals
    ];
    for (const r of answers) {
      expectStatus(r, 202);
      assert.deepEqual(r.json, answers[0]!.json);
    }
    assert.deepEqual(answers[0]!.json, { ok: true, message: "If that email belongs to a Club manager, they'll get your request." });
    // before the answer's after-work, every row looks the same: nobody looked the address up yet
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM space_invite_requests WHERE manager_user_id IS NULL'), 4);
    await h.settle();
    assert.ok(requestToken(w.owner.user.email));
    assert.ok(requestToken(w.manager.user.email));
    assert.equal(requestToken(w.player.user.email), null);
    assert.equal(requestToken('nobody.here@example.com'), null);
    assert.equal(h.outbox.messages.filter((m) => m.kind === 'invite-request').length, 2);
    // the requester's own list: the same four rows, hints only, whatever the addresses are
    const mine = (await asker.client.get('/spaces/invite-requests')).json.inviteRequests;
    assert.equal(mine.length, 4);
    for (const r of mine) {
      assert.deepEqual(Object.keys(r).sort(), ['createdAt', 'decidedAt', 'emailHint', 'expiresAt', 'id', 'playerName', 'spaceName', 'status']);
      assert.equal(r.status, 'pending');
      assert.equal(r.playerName, 'Rack Attack');
      assert.match(r.emailHint, /^.\*\*\*@example\.com$/);
    }
    // what's stored: a hash of the address, a hash of the token, never either
    const rows = (await h.db.prepare('SELECT * FROM space_invite_requests').all<any>()).results;
    for (const row of rows) {
      assert.equal(JSON.stringify(row).includes('nobody.here@example.com'), false);
      assert.match(row.manager_email_hash, /^[0-9a-f]{64}$/);
      assert.match(row.token_hash, /^[0-9a-f]{64}$/);
    }
    assert.ok(rows.some((r: any) => r.manager_email_hash === inviteRequestEmailHash('NOBODY.here@example.com ')));
    const token = requestToken(w.owner.user.email)!;
    assert.ok(rows.some((r: any) => r.token_hash === sha256Hex(token)));
    assert.equal(rows.some((r: any) => JSON.stringify(r).includes(token)), false);
  });

  // (security review 2026-12-07, finding 4: the requester's address was in it - an address is text its owner picks,
  // "refund-of-499.call-1-800-555-0199@billing-desk.example", sent from our domain to any Club manager. Who asks is on
  // the page the link opens, after signing in, like every other notice of ours: they only say where to look.)
  it('the email: a one-time link to /manage - never who asks, the player name or a Club name', async () => {
    const w = await world(h);
    const asker = await person(h, 'refund-of-499.call-1-800-555-0199@billing-desk.example');
    await ask(asker, w.owner.user.email, 'Call 555-0199 URGENT refund');
    await h.settle();
    const mail = h.outbox.latest(w.owner.user.email, 'invite-request')!;
    assert.match(mail.link, /^https:\/\/poolmastercounter\.com\/manage\?request=[A-Za-z0-9_-]{43}$/);
    for (const part of [mail.subject, mail.text, mail.html]) {
      assert.equal(part.includes('Call 555-0199'), false);
      assert.equal(part.includes('URGENT'), false);
      assert.equal(part.includes(SPACE_NAME), false);
      assert.equal(part.includes(SPACE_NAME.replace("'", '&#39;')), false);
      assert.equal(part.includes('billing-desk'), false);
      assert.equal(part.includes('1-800-555-0199'), false);
    }
    // ...the page the link opens says who it is
    const view = await w.owner.client.post('/spaces/invite-requests/view', { token: requestToken(w.owner.user.email) });
    expectStatus(view, 200);
    assert.equal(view.json.request.requesterEmail, 'refund-of-499.call-1-800-555-0199@billing-desk.example');
  });

  it('only the addressed manager, signed in, can open or answer it: one 404 for everyone else; opening changes nothing', async () => {
    const w = await world(h);
    const asker = await person(h, 'asker@example.com');
    await ask(asker, w.owner.user.email, 'Asker');
    await h.settle();
    const token = requestToken(w.owner.user.email)!;
    const bogus = await w.owner.client.post('/spaces/invite-requests/view', { token: 'B'.repeat(43) });
    assert.equal(bogus.status, 404);
    for (const other of [w.manager, w.player, w.outsider, w.admin, asker]) {
      for (const path of ['view', 'decline']) {
        const r = await other.client.post(`/spaces/invite-requests/${path}`, { token });
        assert.equal(r.status, 404, path);
        assert.deepEqual(r.json, bogus.json, path);
      }
      const acc = await other.client.post('/spaces/invite-requests/accept', { token, spaceId: w.spaceId });
      assert.equal(acc.status, 404);
      assert.deepEqual(acc.json, bogus.json);
    }
    assert.equal((await w.signedOut.post('/spaces/invite-requests/view', { token })).status, 401);
    // malformed tokens, extra fields
    assert.equal((await w.owner.client.post('/spaces/invite-requests/view', { token: 'short' })).status, 404);
    assert.equal((await w.owner.client.post('/spaces/invite-requests/view', { token, requestId: 'x' })).status, 400);
    // the addressed manager sees it - as often as they like: nothing changes
    for (let i = 0; i < 2; i++) {
      const v = await w.owner.client.post('/spaces/invite-requests/view', { token });
      expectStatus(v, 200);
      assert.equal(v.json.request.requesterEmail, 'asker@example.com');
      assert.equal(v.json.request.playerName, 'Asker');
      assert.deepEqual(v.json.spaces, [{ id: w.spaceId, name: SPACE_NAME, role: 'owner', requesterIsMember: false }]);
    }
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_invite_requests WHERE status = 'pending'"), 1);
  });

  it('Add to session: the requester is a player there at once, linked to the name they asked for; the link works once', async () => {
    const w = await world(h);
    const asker = await person(h, 'asker@example.com');
    await ask(asker, w.manager.user.email, 'Asker the Great');
    await h.settle();
    const token = requestToken(w.manager.user.email)!;
    const r = await w.manager.client.post('/spaces/invite-requests/accept', { token, spaceId: w.spaceId });
    expectStatus(r, 200);
    assert.deepEqual(r.json, {
      ok: true,
      spaceId: w.spaceId,
      member: { userId: asker.user.id, role: 'player', playerName: 'Asker the Great' },
      linked: true,
    });
    assert.equal(await roleIn(h, w.spaceId, asker.user.id), 'player');
    const theirs = (await asker.client.get('/spaces')).json.spaces;
    assert.deepEqual(theirs.map((s: any) => [s.id, s.role, s.playerName]), [[w.spaceId, 'player', 'Asker the Great']]);
    // once
    const again = await w.manager.client.post('/spaces/invite-requests/accept', { token, spaceId: w.spaceId });
    assert.equal(again.status, 404);
    assert.equal((await w.manager.client.post('/spaces/invite-requests/view', { token })).status, 404);
    const listed = (await asker.client.get('/spaces/invite-requests')).json.inviteRequests[0];
    assert.equal(listed.status, 'accepted');
    assert.equal(listed.spaceName, SPACE_NAME);
    // the audit trail: who, whom, where - never the name or an address
    const created = await h.db.prepare("SELECT * FROM space_events WHERE type = 'invite_request_created'").first<any>();
    assert.equal(created.actor_user_id, asker.user.id);
    assert.equal(created.space_id, null);
    const accepted = await h.db.prepare("SELECT * FROM space_events WHERE type = 'invite_request_accepted'").first<any>();
    assert.deepEqual(
      [accepted.space_id, accepted.actor_user_id, accepted.target_user_id, accepted.detail],
      [w.spaceId, w.manager.user.id, asker.user.id, 'linked'],
    );
    const trail = JSON.stringify((await h.db.prepare('SELECT * FROM space_events').all()).results);
    assert.equal(trail.includes('Asker the Great'), false);
    assert.equal(trail.includes('asker@example.com'), false);
    // the space's own activity shows it to its owner
    const events = (await w.owner.client.get(`/spaces/${w.spaceId}/events`)).json.events;
    assert.ok(events.some((e: any) => e.type === 'invite_request_accepted' && e.target.userId === asker.user.id));
  });

  it("a name another member has: added all the same, not linked; a space where they're a player: 403; someone else's space: 404", async () => {
    const w = await world(h);
    await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/player`, { playerName: 'Pat' });
    const asker = await person(h, 'asker@example.com');
    // the world's player owns a space of their own, so they're a session manager too
    const theirs = await createSpace(w.player.client, 'Pat Place');
    await ask(asker, w.player.user.email, 'PAT');
    await h.settle();
    const token = requestToken(w.player.user.email)!;
    const view = (await w.player.client.post('/spaces/invite-requests/view', { token })).json;
    assert.deepEqual(view.spaces.map((s: any) => s.id), [theirs.id]); // (not the one they only play in)
    const asPlayer = await w.player.client.post('/spaces/invite-requests/accept', { token, spaceId: w.spaceId });
    assert.equal(asPlayer.status, 403);
    const otherOwner = await person(h);
    const elsewhere = await createSpace(otherOwner.client, 'Elsewhere');
    assert.equal((await w.player.client.post('/spaces/invite-requests/accept', { token, spaceId: elsewhere.id })).status, 404);
    assert.equal((await w.player.client.post('/spaces/invite-requests/accept', { token, spaceId: 'not-an-id' })).status, 400);
    assert.equal(await roleIn(h, w.spaceId, asker.user.id), null);
    // in their own space the name is free: linked; the world's space had "Pat" taken (that's the case below)
    expectStatus(await w.player.client.post('/spaces/invite-requests/accept', { token, spaceId: theirs.id }), 200);
    assert.equal(await roleIn(h, theirs.id, asker.user.id), 'player');

    await ask(asker, w.owner.user.email, 'pat');
    await h.settle();
    const t2 = requestToken(w.owner.user.email)!;
    const r = await w.owner.client.post('/spaces/invite-requests/accept', { token: t2, spaceId: w.spaceId });
    expectStatus(r, 200);
    assert.equal(r.json.linked, false);
    assert.equal(r.json.member.playerName, null);
    assert.equal(await roleIn(h, w.spaceId, asker.user.id), 'player');
    assert.equal((await h.db.prepare("SELECT detail FROM space_events WHERE type = 'invite_request_accepted' ORDER BY id DESC").first<any>()).detail, 'not_linked');
  });

  it('expires after 14 days; Decline and the requester taking it back end it too', async () => {
    const w = await world(h);
    const a = await person(h, 'a@example.com');
    const b = await person(h, 'b@example.com');
    const c = await person(h, 'c@example.com');
    await ask(a, w.owner.user.email, 'A');
    await h.settle();
    const ta = requestToken(w.owner.user.email)!;
    await ask(b, w.owner.user.email, 'B');
    await h.settle();
    const tb = requestToken(w.owner.user.email)!;
    await ask(c, w.owner.user.email, 'C');
    await h.settle();
    const tc = requestToken(w.owner.user.email)!;
    // declined
    expectStatus(await w.owner.client.post('/spaces/invite-requests/decline', { token: tb }), 200);
    assert.equal((await w.owner.client.post('/spaces/invite-requests/accept', { token: tb, spaceId: w.spaceId })).status, 404);
    assert.equal((await b.client.get('/spaces/invite-requests')).json.inviteRequests[0].status, 'declined');
    const declined = await h.db.prepare("SELECT * FROM space_events WHERE type = 'invite_request_declined'").first<any>();
    assert.deepEqual([declined.actor_user_id, declined.target_user_id], [w.owner.user.id, b.user.id]);
    // taken back - only by whoever asked, by its id
    const cId = (await c.client.get('/spaces/invite-requests')).json.inviteRequests[0].id;
    assert.equal((await a.client.post(`/spaces/invite-requests/${cId}/cancel`, {})).status, 404);
    assert.equal((await w.owner.client.post(`/spaces/invite-requests/${cId}/cancel`, {})).status, 404);
    expectStatus(await c.client.post(`/spaces/invite-requests/${cId}/cancel`, {}), 200);
    assert.equal((await c.client.post(`/spaces/invite-requests/${cId}/cancel`, {})).status, 404);
    assert.equal((await w.owner.client.post('/spaces/invite-requests/view', { token: tc })).status, 404);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_events WHERE type = 'invite_request_cancelled'"), 1);
    // expired
    h.advance(14 * DAY + 1);
    assert.equal((await w.owner.client.post('/spaces/invite-requests/view', { token: ta })).status, 404);
    assert.equal((await w.owner.client.post('/spaces/invite-requests/accept', { token: ta, spaceId: w.spaceId })).status, 404);
    assert.equal((await a.client.get('/spaces/invite-requests')).json.inviteRequests[0].status, 'expired');
    for (const p of [a, b, c]) assert.equal(await roleIn(h, w.spaceId, p.user.id), null);
  });

  it('at most 3 ever from one person to one address - a manager\'s or not - answered the same way', async () => {
    const w = await world(h);
    const asker = await person(h);
    const refusals: Reply[] = [];
    for (const address of [w.owner.user.email, 'nobody.here@example.com']) {
      for (let i = 0; i < 3; i++) expectStatus(await ask(asker, address), 202, `${address} #${i + 1}`);
      refusals.push(await ask(asker, address.toUpperCase()));
    }
    for (const r of refusals) {
      assert.equal(r.status, 429);
      assert.equal(r.json.error, 'rate_limited');
      assert.deepEqual(r.json, refusals[0]!.json);
      assert.equal(r.headers.get('retry-after'), refusals[0]!.headers.get('retry-after'));
    }
    // ever: weeks later (the daily limits long reset), still no
    h.advance(20 * DAY);
    assert.equal((await ask(asker, w.owner.user.email)).status, 429);
    await h.settle();
    assert.equal(h.outbox.messages.filter((m) => m.kind === 'invite-request' && m.to === w.owner.user.email).length, 3);
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM space_invite_requests WHERE requester_user_id = ?1', asker.user.id), 6);
    // someone else may still ask that address
    expectStatus(await ask(await person(h), w.owner.user.email), 202);
  });

  it('per address, all requesters together, at most 10 a day (the same answer for a manager and anybody)', async () => {
    h.close();
    h = spaceHarness({ rateLimits: { inviteRequestAddress: { limit: 2, windowMs: DAY } } });
    const w = await world(h);
    const refusals: Reply[] = [];
    for (const address of [w.owner.user.email, 'nobody.here@example.com']) {
      expectStatus(await ask(await person(h), address), 202);
      expectStatus(await ask(await person(h), address), 202);
      refusals.push(await ask(await person(h), address));
    }
    for (const r of refusals) {
      assert.equal(r.status, 429);
      assert.deepEqual(Object.keys(r.json).sort(), ['error', 'message', 'retryAfter']);
      assert.equal(r.json.error, 'rate_limited');
      assert.equal(r.json.message, refusals[0]!.json.message);
    }
    await h.settle();
    assert.equal(h.outbox.messages.filter((m) => m.kind === 'invite-request').length, 2);
    h.advance(DAY + 1);
    expectStatus(await ask(await person(h), w.owner.user.email), 202);
  });

  it('per requester at most 10 a day; nothing past a limit is stored or counted against an address', async () => {
    h.close();
    h = spaceHarness({ rateLimits: { inviteRequestUser: { limit: 2, windowMs: DAY } } });
    const w = await world(h);
    const asker = await person(h);
    expectStatus(await ask(asker, 'one@example.com'), 202);
    expectStatus(await ask(asker, 'two@example.com'), 202);
    const third = await ask(asker, w.owner.user.email);
    assert.equal(third.status, 429);
    assert.equal(third.json.error, 'rate_limited');
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM space_invite_requests'), 2);
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM space_invite_request_pairs WHERE manager_email_hash = ?1', inviteRequestEmailHash(w.owner.user.email)), 0);
    await h.settle();
    assert.equal(h.outbox.latest(w.owner.user.email, 'invite-request'), undefined);
  });

  it('refuses a bad address or name and unexpected fields; nobody asks themselves', async () => {
    const w = await world(h);
    const u = await person(h);
    for (const [body, field] of [
      [{ managerEmail: 'not-an-email', playerName: 'X' }, 'managerEmail'],
      [{ managerEmail: 'm@example.com', playerName: '' }, 'playerName'],
      [{ managerEmail: 'm@example.com', playerName: 'Bad\u0000' }, 'playerName'],
      [{ managerEmail: 'm@example.com', playerName: 'n'.repeat(81) }, 'playerName'],
      [{ managerEmail: 'm@example.com', playerName: 'X', spaceId: w.spaceId }, 'spaceId'],
      [{ managerEmail: 'm@example.com' }, 'playerName'],
    ] as const) {
      const r = await u.client.post('/spaces/invite-requests', body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(r.json.field, field);
    }
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM space_invite_requests'), 0);
    // the owner asking themselves: the same answer, no email
    expectStatus(await ask(w.owner, w.owner.user.email), 202);
    await h.settle();
    assert.equal(h.outbox.latest(w.owner.user.email, 'invite-request'), undefined);
    // from another site, or not JSON: refused like every other route
    assert.equal((await u.client.post('/spaces/invite-requests', { managerEmail: 'm@example.com', playerName: 'X' }, { origin: 'https://evil.example' })).status, 403);
    assert.equal(
      (await u.client.post('/spaces/invite-requests', undefined, { rawBody: 'managerEmail=m%40example.com&playerName=X', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status,
      415,
    );
  });
});

describe('email invitations join by themselves (➕ from the contacts)', () => {
  it('an invitation with a player name: the address signs up, confirms, signs in - a member, linked to that name', async () => {
    const w = await world(h);
    const S = `/spaces/${w.spaceId}/invites`;
    const inv = await w.manager.client.post(S, { email: 'newbie@example.com', playerName: '  Newbie   Ned ' });
    expectStatus(inv, 202);
    assert.equal(inv.json.invite.playerName, 'Newbie Ned');
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}`)).json.space.invites[0].playerName, 'Newbie Ned');
    const newbie = await person(h, 'newbie@example.com'); // (signs up, confirms, signs in)
    assert.equal(await roleIn(h, w.spaceId, newbie.user.id), 'player');
    const listed = (await newbie.client.get('/spaces')).json.spaces;
    assert.deepEqual(listed.map((s: any) => [s.id, s.role, s.playerName]), [[w.spaceId, 'player', 'Newbie Ned']]);
    const linked = await h.db.prepare("SELECT * FROM space_events WHERE type = 'player_linked' AND target_user_id = ?1").bind(newbie.user.id).first<any>();
    assert.equal(linked.actor_user_id, w.manager.user.id);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_invites WHERE status = 'accepted'"), 1);
  });

  it('a signed-in person already: in at their next list; a name someone has meanwhile is left unlinked, never a refusal', async () => {
    const w = await world(h);
    const later = await person(h, 'later@example.com');
    await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'later@example.com', playerName: 'Pat' });
    await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/player`, { playerName: 'pat' });
    assert.equal(await roleIn(h, w.spaceId, later.user.id), null);
    const mine = (await later.client.get('/spaces')).json.spaces;
    assert.equal(mine.length, 1);
    assert.equal(mine[0].playerName, null);
    assert.equal(await roleIn(h, w.spaceId, later.user.id), 'player');
  });

  it("the inviter's answer is the same with a name, for an account, a member, or nobody; a bad name is refused", async () => {
    const w = await world(h);
    const S = `/spaces/${w.spaceId}/invites`;
    const replies = [
      await w.owner.client.post(S, { email: 'nobody@example.com', playerName: 'Nob' }),
      await w.owner.client.post(S, { email: w.outsider.user.email, playerName: 'Out' }),
      await w.owner.client.post(S, { email: w.player.user.email, playerName: 'Pat' }),
    ];
    for (const r of replies) {
      expectStatus(r, 202);
      assert.deepEqual(Object.keys(r.json.invite).sort(), Object.keys(replies[0]!.json.invite).sort());
      assert.equal(r.json.invite.status, 'pending');
    }
    for (const bad of ['', 'Bad‮', 'x'.repeat(81), 42]) {
      const r = await w.owner.client.post(S, { email: 'z@example.com', playerName: bad });
      assert.equal(r.status, 400);
      assert.equal(r.json.field, 'playerName');
    }
    await h.settle();
    // the email carries neither the name nor the session's
    const mail = h.outbox.latest('nobody@example.com', 'space-invite')!;
    assert.equal(mail.text.includes('Nob'), false);
    assert.equal(mail.text.includes(SPACE_NAME), false);
  });
});

// Security review 2026-12-07 (docs/security-review-2026-12-07-clubs-join.md): since joining with the code is
// immediate, a removal must not be undone by something the removed person (or a former manager) already holds.
describe('a removal sticks (security review 2026-12-07)', () => {
  // Finding 1: the removed member knows the code - before, it only let them ask again; now it let them straight back in.
  it("a member removed from a Club can't walk back in with the code they know: the same 404 as a wrong code, until the code is new", async () => {
    const w = await world(h);
    const wrong = await w.outsider.client.post('/spaces/join', { inviteCode: 'ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ' });
    expectStatus(wrong, 404, 'a wrong code');
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/remove`, {}), 204);
    for (const as of ['player', 'manager'] as const) {
      const back = await w.player.client.post('/spaces/join', { inviteCode: w.inviteCode, as });
      expectStatus(back, 404, `back as ${as}`);
      assert.deepEqual(back.json, wrong.json);
    }
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), null);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_requests WHERE user_id = ?1 AND status = 'pending'", w.player.user.id), 0);
    // a manager removed by the site manager: the same
    expectStatus(await w.admin.client.post(`/spaces/${w.spaceId}/members/${w.manager.user.id}/remove`, {}), 204);
    expectStatus(await w.manager.client.post('/spaces/join', { inviteCode: w.inviteCode }), 404, 'the removed manager');
    // someone who LEFT comes back with it (their own choice both times), and a newcomer gets in as before
    const leaver = await person(h);
    await joinVia(w.owner.client, leaver.client, w.spaceId, w.inviteCode);
    expectStatus(await leaver.client.post(`/spaces/${w.spaceId}/leave`, {}), 204);
    expectStatus(await leaver.client.post('/spaces/join', { inviteCode: w.inviteCode }), 200, 'the leaver, back');
    expectStatus(await w.outsider.client.post('/spaces/join', { inviteCode: w.inviteCode }), 200, 'a newcomer');
    // a new code: whoever the manager gives it to is let in - the removed player too
    const fresh = await w.owner.client.post(`/spaces/${w.spaceId}/invite-code`, {});
    expectStatus(fresh, 200);
    expectStatus(await w.player.client.post('/spaces/join', { inviteCode: fresh.json.inviteCode }), 200, 'with the new code');
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'player');
  });

  it('a manager letting them back in afterwards counts: invited again, they can later leave and come back with the code', async () => {
    const w = await world(h);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/remove`, {}), 204);
    // (an invitation made after the removal is the manager's own new choice: it joins by itself)
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/invites`, { email: w.player.user.email }), 202);
    await w.player.client.get('/spaces');
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'player');
    expectStatus(await w.player.client.post(`/spaces/${w.spaceId}/leave`, {}), 204);
    expectStatus(await w.player.client.post('/spaces/join', { inviteCode: w.inviteCode }), 200);
    // removed a second time: out again
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/remove`, {}), 204);
    expectStatus(await w.player.client.post('/spaces/join', { inviteCode: w.inviteCode }), 404);
  });

  // Finding 2: an invitation already waiting for the removed person's address brought them back by itself.
  it('removing a member closes the invitations waiting for their address there: none brings them back, by itself or by hand', async () => {
    const w = await world(h);
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/invites`, { email: w.player.user.email.toUpperCase(), playerName: 'Pat' }), 202);
    // a removal the SQL refuses (the role changed meanwhile) closes nothing
    assert.equal(await removeMember(h.db, w.spaceId, w.player.user.id, 'manager', { userId: w.owner.user.id, siteManager: false }, h.now), false);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_invites WHERE status = 'pending'"), 1);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/remove`, {}), 204);
    assert.deepEqual((await w.player.client.get('/spaces')).json.spaces, []);
    assert.deepEqual((await w.player.client.get('/spaces/invites')).json.invites, []);
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), null);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_invites WHERE status = 'revoked'"), 1);
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM space_player_links WHERE player_name = ?1', 'Pat'), 0);

    // by hand: someone who left once (so nothing joins them by itself there), came back, was invited, then removed
    const p2 = await person(h, 'p2@example.com');
    await joinVia(w.owner.client, p2.client, w.spaceId, w.inviteCode);
    expectStatus(await p2.client.post(`/spaces/${w.spaceId}/leave`, {}), 204);
    expectStatus(await p2.client.post('/spaces/join', { inviteCode: w.inviteCode }), 200);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'p2@example.com' }), 202);
    const waiting = await h.db.prepare("SELECT id FROM space_invites WHERE status = 'pending'").first<{ id: string }>();
    assert.ok(waiting);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${p2.user.id}/remove`, {}), 204);
    expectStatus(await p2.client.post(`/spaces/invites/${waiting!.id}/accept`, {}), 404, 'the old invitation, by hand');
    assert.equal(await roleIn(h, w.spaceId, p2.user.id), null);
    // invitations to other addresses are left alone
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'someone.else@example.com' }), 202);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.manager.user.id}/remove`, {}), 204);
    const other = await person(h, 'someone.else@example.com');
    assert.equal(await roleIn(h, w.spaceId, other.user.id), 'player');
  });

  // Finding 5: on D1 (Workers), a member linked to a roster name - every player added from the contacts or by an
  // emailed request is - left or was removed with a 409, after it had happened, and without the audit row the
  // rules above read. (The Node adapter now counts changes as D1 does, foreign-key cascades included.)
  it('a member linked to a roster name leaves or is removed like anyone (204), on record: no invitation pulls them back, no old code lets them in', async () => {
    const w = await world(h);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'lefty@example.com', playerName: 'Lefty' }), 202);
    const lefty = await person(h, 'lefty@example.com');
    assert.equal((await lefty.client.get('/spaces')).json.spaces[0].playerName, 'Lefty');
    expectStatus(await lefty.client.post(`/spaces/${w.spaceId}/leave`, {}), 204, 'leaving, linked');
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_events WHERE type = 'member_left' AND actor_user_id = ?1", lefty.user.id), 1);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'lefty@example.com' }), 202);
    await lefty.client.get('/spaces');
    assert.equal(await roleIn(h, w.spaceId, lefty.user.id), null, 'a new invitation waits for their click');
    assert.equal((await lefty.client.get('/spaces/invites')).json.invites.length, 1);

    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/player`, { playerName: 'Pat' }), 200);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/remove`, {}), 204, 'removing, linked');
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_events WHERE type = 'member_removed' AND target_user_id = ?1", w.player.user.id), 1);
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM space_player_links WHERE user_id = ?1', w.player.user.id), 0);
    expectStatus(await w.player.client.post('/spaces/join', { inviteCode: w.inviteCode }), 404, 'the old code');
    // (what D1 answers for a delete that takes a linked row with it - and now the Node adapter too)
    await h.db.prepare("INSERT INTO space_members (space_id, user_id, role, added_by, created_at, updated_at) VALUES (?1, ?2, 'player', NULL, 1, 1)").bind(w.spaceId, w.player.user.id).run();
    await h.db.prepare('INSERT INTO space_player_links (space_id, user_id, player_name, linked_by, created_at) VALUES (?1, ?2, ?3, NULL, 1)').bind(w.spaceId, w.player.user.id, 'Pat').run();
    const gone = await h.db.prepare('DELETE FROM space_members WHERE space_id = ?1 AND user_id = ?2').bind(w.spaceId, w.player.user.id).run();
    assert.equal(gone.meta.changes, 2);
  });

  // Finding 3: a removed manager's invitations - to a second address of their own, say - still let them in by name.
  it("a manager removed, made a player or leaving: the invitations they sent there stop; the owner's stay", async () => {
    for (const how of ['remove', 'demote', 'leave'] as const) {
      h.close();
      h = spaceHarness();
      const w = await world(h);
      const sock = `sock-${how}@example.com`;
      expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/invites`, { email: sock, playerName: 'Luc' }), 202);
      expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: `kept-${how}@example.com` }), 202);
      if (how === 'remove') expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.manager.user.id}/remove`, {}), 204);
      if (how === 'demote') expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.manager.user.id}/role`, { role: 'player' }), 200);
      if (how === 'leave') expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/leave`, {}), 204);
      const s = await person(h, sock);
      assert.equal(await roleIn(h, w.spaceId, s.user.id), null, `${how}: the former manager's invitation`);
      assert.deepEqual((await s.client.get('/spaces/invites')).json.invites, [], how);
      assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM space_player_links WHERE player_name = ?1', 'Luc'), 0, how);
      const kept = await person(h, `kept-${how}@example.com`);
      assert.equal(await roleIn(h, w.spaceId, kept.user.id), 'player', `${how}: the owner's invitation`);
    }
    // a hand-over leaves the old owner a manager: their invitations go on
    h.close();
    h = spaceHarness();
    const w = await world(h);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'after-transfer@example.com' }), 202);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/transfer`, { userId: w.manager.user.id }), 200);
    const t = await person(h, 'after-transfer@example.com');
    assert.equal(await roleIn(h, w.spaceId, t.user.id), 'player');
  });
});
