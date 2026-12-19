import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { deleteDoc, getDoc, listDocs, putDoc } from '../src/account-data.ts';
import { listAccountUsers } from '../src/store.ts';
import { Harness } from './helpers.ts';

let h: Harness;
beforeEach(() => {
  h = new Harness();
});
afterEach(() => {
  h.close();
});

describe('account isolation', () => {
  it('each sign-up gets its own account, and each session sees only its own user', async () => {
    const a = await h.signedIn('alice@example.com', undefined, 'Alice');
    const b = await h.signedIn('bob@example.com', undefined, 'Bob');
    assert.notEqual(a.user.accountId, b.user.accountId);
    assert.notEqual(a.user.id, b.user.id);
    assert.equal((await a.client.get('/me')).json.user.email, 'alice@example.com');
    assert.equal((await b.client.get('/me')).json.user.email, 'bob@example.com');
  });

  it('lists only the users of the asked account', async () => {
    const a = await h.signup('alice@example.com');
    const b = await h.signup('bob@example.com');
    const usersA = await listAccountUsers(h.db, a.user.accountId);
    assert.deepEqual(usersA.map((u) => u.email), ['alice@example.com']);
    const usersB = await listAccountUsers(h.db, b.user.accountId);
    assert.deepEqual(usersB.map((u) => u.email), ['bob@example.com']);
  });

  it('account_data rows are reachable only through their own account', async () => {
    const a = await h.signup('alice@example.com');
    const b = await h.signup('bob@example.com');
    await putDoc(h.db, a.user.accountId, 'players', 'p1', { name: 'Alice', rating: 610 }, a.user.id, h.now);

    assert.deepEqual((await getDoc(h.db, a.user.accountId, 'players', 'p1'))?.data, { name: 'Alice', rating: 610 });
    assert.equal(await getDoc(h.db, b.user.accountId, 'players', 'p1'), null);
    assert.deepEqual(await listDocs(h.db, b.user.accountId, 'players'), []);
    assert.equal(await deleteDoc(h.db, b.user.accountId, 'players', 'p1'), false);

    // B writing the same collection/doc id makes B's own row; A's is untouched.
    await putDoc(h.db, b.user.accountId, 'players', 'p1', { name: 'Bob' }, b.user.id, h.now);
    assert.deepEqual((await getDoc(h.db, a.user.accountId, 'players', 'p1'))?.data, { name: 'Alice', rating: 610 });
    assert.deepEqual((await getDoc(h.db, b.user.accountId, 'players', 'p1'))?.data, { name: 'Bob' });
    assert.equal((await listDocs(h.db, a.user.accountId, 'players')).length, 1);
  });

  it('a stolen database row is not a session: the stored hash does not work as a cookie', async () => {
    const a = await h.signedIn('alice@example.com');
    const row = await h.db.prepare('SELECT token_hash FROM sessions').first<{ token_hash: string }>();
    const thief = h.client();
    thief.cookie = row?.token_hash ?? null;
    assert.equal((await thief.get('/me')).status, 401);
    assert.ok(a.client.cookie);
  });

  it("one user's links cannot touch another user", async () => {
    await h.signup('alice@example.com');
    const b = await h.signedIn('bob@example.com');
    await h.client().post('/password/forgot', { email: 'alice@example.com' });
    await h.settle();
    const aliceToken = h.tokenFromEmail('alice@example.com', 'reset-password');
    const r = await h.client().post('/password/reset', { token: aliceToken, password: 'new secret for alice' });
    assert.equal(r.json.user.email, 'alice@example.com');
    assert.equal((await b.client.get('/me')).status, 200, "Bob's session is untouched");
    assert.equal((await h.client().post('/login', { email: 'bob@example.com', password: 'chalk the cue twice' })).status, 200);
  });

  it('deleting an account removes its users, sessions and data (foreign keys)', async () => {
    const a = await h.signedIn('alice@example.com');
    const b = await h.signedIn('bob@example.com');
    await putDoc(h.db, a.user.accountId, 'games', 'g1', { score: [5, 3] }, a.user.id, h.now);
    await h.db.prepare('DELETE FROM accounts WHERE id = ?1').bind(a.user.accountId).run();
    assert.equal(await h.db.prepare('SELECT id FROM users WHERE account_id = ?1').bind(a.user.accountId).first(), null);
    assert.equal((await h.db.prepare('SELECT COUNT(*) AS n FROM account_data').first<{ n: number }>())?.n, 0);
    assert.equal((await a.client.get('/me')).status, 401);
    assert.equal((await b.client.get('/me')).status, 200);
  });
});
