// All SQL for passkeys (migration 0007_passkeys.sql): the credentials and the challenges.
// Rule (as in store.ts): a passkey is changed or removed only through the signed-in user's id - every such
// statement has `user_id = ?` in its WHERE, so another user's passkey answers exactly like one that doesn't exist.
import { newId, sha256Hex } from './crypto.ts';
import type { SqlDatabase } from './db.ts';

/** A passkey challenge lives 5 minutes, and is good once. */
export const PASSKEY_CHALLENGE_TTL_MS = 5 * 60 * 1000;
/** Most passkeys one user may have (the owner's "a sensible cap", 2026-12-08: a phone, a computer, a key or two...). */
export const PASSKEYS_PER_USER = 10;

export type ChallengeKind = 'register' | 'login';

export interface PasskeyRow {
  id: string;
  credential_id: string;
  user_id: string;
  public_key: string;
  sign_count: number;
  transports: string | null;
  name: string | null;
  aaguid: string | null;
  backed_up: number;
  created_at: number;
  last_used_at: number | null;
}

const COLUMNS = 'id, credential_id, user_id, public_key, sign_count, transports, name, aaguid, backed_up, created_at, last_used_at';

// ---- challenges ------------------------------------------------------------------------------

/**
 * Keeps a challenge just handed out. Expired ones go first (the table holds about five minutes' worth, whatever
 * the traffic); a registration challenge retires the user's older ones (only the newest "Add a passkey" works).
 */
export async function saveChallenge(
  db: SqlDatabase,
  kind: ChallengeKind,
  challenge: string,
  userId: string | null,
  now: number,
): Promise<void> {
  const statements = [db.prepare('DELETE FROM passkey_challenges WHERE expires_at <= ?1').bind(now)];
  if (kind === 'register' && userId) {
    statements.push(db.prepare("DELETE FROM passkey_challenges WHERE kind = 'register' AND user_id = ?1").bind(userId));
  }
  statements.push(
    db
      .prepare('INSERT INTO passkey_challenges (challenge_hash, kind, user_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)')
      .bind(sha256Hex(challenge), kind, userId, now, now + PASSKEY_CHALLENGE_TTL_MS),
  );
  await db.batch(statements);
}

/**
 * Uses a challenge up, whatever comes next (one try per challenge): its user and expiry, or null if it was never
 * handed out, is of the other kind, or was used already. Expiry is the caller's to check (to say "too slow").
 */
export async function takeChallenge(
  db: SqlDatabase,
  kind: ChallengeKind,
  challenge: string,
): Promise<{ userId: string | null; expiresAt: number } | null> {
  const row = await db
    .prepare('DELETE FROM passkey_challenges WHERE challenge_hash = ?1 AND kind = ?2 RETURNING user_id, expires_at')
    .bind(sha256Hex(challenge), kind)
    .first<{ user_id: string | null; expires_at: number }>();
  return row ? { userId: row.user_id, expiresAt: row.expires_at } : null;
}

// ---- passkeys --------------------------------------------------------------------------------

export function listPasskeys(db: SqlDatabase, userId: string): Promise<PasskeyRow[]> {
  return db
    .prepare(`SELECT ${COLUMNS} FROM passkeys WHERE user_id = ?1 ORDER BY created_at, id`)
    .bind(userId)
    .all<PasskeyRow>()
    .then((r) => r.results);
}

export async function countPasskeys(db: SqlDatabase, userId: string): Promise<number> {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?1').bind(userId).first<{ n: number }>();
  return row?.n ?? 0;
}

/** The passkey a sign-in presents (its credential id is unique across all users). */
export function findPasskeyByCredentialId(db: SqlDatabase, credentialId: string): Promise<PasskeyRow | null> {
  return db.prepare(`SELECT ${COLUMNS} FROM passkeys WHERE credential_id = ?1`).bind(credentialId).first<PasskeyRow>();
}

export interface NewPasskey {
  userId: string;
  credentialId: string;
  publicKey: string;
  signCount: number;
  transports: string[] | null;
  name: string | null;
  aaguid: string | null;
  backedUp: boolean;
  now: number;
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Error && /UNIQUE constraint failed/i.test(err.message);
}

/**
 * Stores a verified passkey - unless the user has `max` already (counted by the INSERT itself, so two at once
 * can't both slip under the cap), or its credential id is stored already.
 */
export async function insertPasskey(db: SqlDatabase, p: NewPasskey, max = PASSKEYS_PER_USER): Promise<PasskeyRow | 'limit' | 'duplicate'> {
  const id = newId();
  const transports = p.transports && p.transports.length ? JSON.stringify(p.transports) : null;
  let changes: number;
  try {
    const result = await db
      .prepare(
        `INSERT INTO passkeys (id, credential_id, user_id, public_key, sign_count, transports, name, aaguid, backed_up, created_at, last_used_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL
         WHERE (SELECT COUNT(*) FROM passkeys WHERE user_id = ?3) < ?11`,
      )
      .bind(id, p.credentialId, p.userId, p.publicKey, p.signCount, transports, p.name, p.aaguid, p.backedUp ? 1 : 0, p.now, max)
      .run();
    changes = result.meta.changes;
  } catch (err) {
    if (isUniqueViolation(err)) return 'duplicate';
    throw err;
  }
  if (changes === 0) return 'limit';
  return {
    id,
    credential_id: p.credentialId,
    user_id: p.userId,
    public_key: p.publicKey,
    sign_count: p.signCount,
    transports,
    name: p.name,
    aaguid: p.aaguid,
    backed_up: p.backedUp ? 1 : 0,
    created_at: p.now,
    last_used_at: null,
  };
}

/**
 * A sign-in's new counter and time, only if the counter still moves forward (or stays 0 on both sides) at the
 * moment of writing: two sign-ins with the same counter at once - a cloned authenticator - can't both pass.
 */
export async function recordPasskeyUse(db: SqlDatabase, id: string, counter: number, backedUp: boolean, now: number): Promise<boolean> {
  const result = await db
    .prepare(
      `UPDATE passkeys SET sign_count = ?2, backed_up = ?3, last_used_at = ?4
       WHERE id = ?1 AND ((?2 = 0 AND sign_count = 0) OR ?2 > sign_count)`,
    )
    .bind(id, counter, backedUp ? 1 : 0, now)
    .run();
  return result.meta.changes > 0;
}

/** Renames one of the user's passkeys (null: no name, the page shows its default); the row, or null if not theirs. */
export function renamePasskey(db: SqlDatabase, userId: string, id: string, name: string | null): Promise<PasskeyRow | null> {
  return db
    .prepare(`UPDATE passkeys SET name = ?3 WHERE id = ?1 AND user_id = ?2 RETURNING ${COLUMNS}`)
    .bind(id, userId, name)
    .first<PasskeyRow>();
}

/** Removes one of the user's passkeys; false if there is no such passkey of theirs. */
export async function deletePasskey(db: SqlDatabase, userId: string, id: string): Promise<boolean> {
  const result = await db.prepare('DELETE FROM passkeys WHERE id = ?1 AND user_id = ?2').bind(id, userId).run();
  return result.meta.changes > 0;
}

/** The daily clean-up's part (store.ts cleanup): challenges past their five minutes. */
export function expiredChallengesStatement(db: SqlDatabase, now: number) {
  return db.prepare('DELETE FROM passkey_challenges WHERE expires_at <= ?1').bind(now);
}
