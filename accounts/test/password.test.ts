import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createPasswordHasher, DEFAULT_SCRYPT_PARAMS } from '../src/password.ts';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, passwordProblem } from '../src/password-policy.ts';
import { FAST_SCRYPT, GOOD_PASSWORD, Harness, OTHER_PASSWORD } from './helpers.ts';

describe('password hashing', () => {
  it('uses scrypt N=2^15, r=8, p=3 by default, with a salt, and verifies', async () => {
    assert.deepEqual(DEFAULT_SCRYPT_PARAMS, { logN: 15, r: 8, p: 3 });
    const hasher = createPasswordHasher();
    const started = Date.now();
    const stored = await hasher.hash(GOOD_PASSWORD);
    const took = Date.now() - started;
    assert.match(stored, /^\$scrypt\$ln=15,r=8,p=3\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/);
    assert.ok(!stored.includes(GOOD_PASSWORD));
    assert.equal(await hasher.verify(GOOD_PASSWORD, stored), true);
    assert.equal(await hasher.verify(OTHER_PASSWORD, stored), false);
    assert.equal(hasher.needsRehash(stored), false);
    console.log(`    (one default-cost scrypt hash took ${took} ms here)`);
  });

  it('salts every hash differently', async () => {
    const hasher = createPasswordHasher({ params: FAST_SCRYPT });
    const a = await hasher.hash(GOOD_PASSWORD);
    const b = await hasher.hash(GOOD_PASSWORD);
    assert.notEqual(a, b);
    assert.equal(await hasher.verify(GOOD_PASSWORD, a), true);
    assert.equal(await hasher.verify(GOOD_PASSWORD, b), true);
  });

  it('stores no plaintext in the database, and the stored hash verifies', async () => {
    const h = new Harness();
    const { user } = await h.signup('stored@example.com');
    const row = await h.db.prepare('SELECT password_hash FROM users WHERE id = ?1').bind(user.id).first<{ password_hash: string }>();
    assert.ok(row);
    assert.ok(row.password_hash.startsWith('$scrypt$'));
    assert.ok(!row.password_hash.includes(GOOD_PASSWORD));
    const everything = JSON.stringify((await h.db.prepare('SELECT * FROM users').all()).results);
    assert.ok(!everything.includes(GOOD_PASSWORD));
    assert.equal(await h.hasher.verify(GOOD_PASSWORD, row.password_hash), true);
    h.close();
  });

  it('treats composed and decomposed accents as the same password (NFKC)', async () => {
    const hasher = createPasswordHasher({ params: FAST_SCRYPT });
    const composed = 'café au lait noir';
    const decomposed = 'café au lait noir';
    const stored = await hasher.hash(composed);
    assert.equal(await hasher.verify(decomposed, stored), true);
  });

  it('refuses malformed or out-of-range stored hashes', async () => {
    const hasher = createPasswordHasher({ params: FAST_SCRYPT });
    for (const bad of ['', 'plain', '$scrypt$ln=99,r=8,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAA', '$argon2id$v=19$m=1,t=1,p=1$x$y']) {
      assert.equal(await hasher.verify(GOOD_PASSWORD, bad), false, bad);
      assert.equal(hasher.needsRehash(bad), true);
    }
  });

  it('flags hashes made with other settings for re-hashing, and sign-in upgrades them', async () => {
    const h = new Harness();
    const { user } = await h.signupConfirmed('upgrade@example.com');
    const weaker = createPasswordHasher({ params: { logN: 10, r: 4, p: 1 } });
    const oldHash = await weaker.hash(GOOD_PASSWORD);
    assert.equal(h.hasher.needsRehash(oldHash), true);
    await h.db.prepare('UPDATE users SET password_hash = ?1 WHERE id = ?2').bind(oldHash, user.id).run();

    assert.equal((await h.client().post('/login', { email: 'upgrade@example.com', password: GOOD_PASSWORD })).status, 200);
    const row = await h.db.prepare('SELECT password_hash FROM users WHERE id = ?1').bind(user.id).first<{ password_hash: string }>();
    assert.ok(row);
    assert.notEqual(row.password_hash, oldHash);
    assert.match(row.password_hash, /^\$scrypt\$ln=10,r=8,p=1\$/);
    assert.equal(h.hasher.needsRehash(row.password_hash), false);
    h.close();
  });

  it('applies the optional pepper and records it in the hash', async () => {
    const peppered = createPasswordHasher({ params: FAST_SCRYPT, pepper: 'pepper-secret' });
    const plain = createPasswordHasher({ params: FAST_SCRYPT });
    const withPepper = await peppered.hash(GOOD_PASSWORD);
    assert.match(withPepper, /^\$scrypt\$ln=10,r=8,p=1,pep=1\$/);
    assert.equal(await peppered.verify(GOOD_PASSWORD, withPepper), true);
    // Without the pepper (or with another one) the hash is useless.
    assert.equal(await plain.verify(GOOD_PASSWORD, withPepper), false);
    const otherPepper = createPasswordHasher({ params: FAST_SCRYPT, pepper: 'another' });
    assert.equal(await otherPepper.verify(GOOD_PASSWORD, withPepper), false);
    // A hash from before the pepper was added still verifies, and is flagged for re-hashing.
    const old = await plain.hash(GOOD_PASSWORD);
    assert.equal(await peppered.verify(GOOD_PASSWORD, old), true);
    assert.equal(peppered.needsRehash(old), true);
  });

  it('uses PASSWORD_PEPPER from the environment', async () => {
    const h = new Harness({ env: { PASSWORD_PEPPER: 'from-env' } });
    const { user } = await h.signup('pep@example.com');
    const row = await h.db.prepare('SELECT password_hash FROM users WHERE id = ?1').bind(user.id).first<{ password_hash: string }>();
    assert.match(row?.password_hash ?? '', /,pep=1\$/);
    h.close();
  });

  it('verifyDummy does a real scrypt run for unknown emails', async () => {
    const hasher = createPasswordHasher({ params: { logN: 14, r: 8, p: 1 } });
    const t0 = performance.now();
    await hasher.verifyDummy(GOOD_PASSWORD);
    const dummy = performance.now() - t0;
    const stored = await hasher.hash(GOOD_PASSWORD);
    const t1 = performance.now();
    await hasher.verify(OTHER_PASSWORD, stored);
    const real = performance.now() - t1;
    assert.ok(dummy > real / 4, `dummy ${dummy.toFixed(1)} ms vs real ${real.toFixed(1)} ms`);
  });
});

describe('password rules', () => {
  it('needs 10 to 256 characters, counted as characters not bytes', () => {
    assert.equal(MIN_PASSWORD_LENGTH, 10);
    assert.equal(MAX_PASSWORD_LENGTH, 256);
    assert.match(passwordProblem('k3#vQ9zLp') ?? '', /at least 10/);
    assert.equal(passwordProblem('k3#vQ9zLp!'), null);
    assert.equal(passwordProblem('\u{1F3B1}'.repeat(10) + 'x'), null); // 11 characters, 41 UTF-16 units
    assert.match(passwordProblem('x'.repeat(100) + 'y'.repeat(157)) ?? '', /at most 256/);
  });

  it('refuses very common passwords and trivial patterns', () => {
    for (const pw of ['password123', 'Password123', '1234567890', 'qwertyuiop', 'iloveyou123', 'aaaaaaaaaaaa', 'abcabcabcabc', '1212121212', 'abcdefghijklm', '9876543210', 'poolmastercounter']) {
      assert.notEqual(passwordProblem(pw), null, pw);
    }
  });

  it('refuses the email or its local part', () => {
    assert.notEqual(passwordProblem('player.one@example.com', { email: 'player.one@example.com' }), null);
    assert.notEqual(passwordProblem('Player.One.Long', { email: 'player.one.long@example.com' }), null);
  });

  it('accepts ordinary passphrases', () => {
    for (const pw of [GOOD_PASSWORD, OTHER_PASSWORD, 'Tr0ub4dor&3xyz', 'mon mot de passe est long']) {
      assert.equal(passwordProblem(pw, { email: 'someone@example.com' }), null, pw);
    }
  });
});
