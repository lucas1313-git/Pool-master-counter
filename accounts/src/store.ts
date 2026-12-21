// All SQL for accounts, users, sessions, one-time tokens and the audit log.
// Rule: anything that belongs to a customer is reached through the signed-in user's account id;
// user/session lookups are by random id or token hash only.
import { newId, newToken, sha256Hex } from './crypto.ts';
import type { SqlDatabase } from './db.ts';
import { expiredChallengesStatement } from './passkey-store.ts';

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days, sliding
export const SESSION_REFRESH_MS = 60 * 60 * 1000; // extend at most once an hour (fewer writes)
/** However much it is used, a session ends this long after sign-in (a copied cookie can't live forever). */
export const SESSION_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
export const RESET_TTL_MS = 60 * 60 * 1000; // 1 hour
export const VERIFY_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export type Role = 'owner' | 'member';

export interface UserRow {
  id: string;
  account_id: string;
  email: string;
  name: string | null;
  password_hash: string;
  role: Role;
  email_verified_at: number | null;
  created_at: number;
  updated_at: number;
  disabled_at: number | null;
  /**
   * When the password was last set through an emailed reset link (migration 0003): proof that whoever
   * chose it reads the mailbox. Site managers need it (see isSiteManager in spaces.ts).
   */
  password_reset_at: number | null;
  /**
   * The phone number given at sign-up or on the account page (migration 0005), normalised (validate.ts
   * readPhone); null for accounts made before. Only for the person themselves (GET /me), site managers (/admin's
   * account lookup), and a Club's owner and managers for the players there who get its night's report (📱 Text the Club:
   * GET .../night/texts - 2026-12-21; the sign-up's notice says they see it): never in publicUser(), any other space
   * answer, an email, a log or the audit trail.
   */
  phone: string | null;
  /** When the account was made, or the phone last saved, with the "we'll use your email and phone" notice shown. */
  contact_notice_at: number | null;
}

/** What the API returns about a user. */
export interface PublicUser {
  id: string;
  email: string;
  name: string | null;
  emailVerified: boolean;
  accountId: string;
  role: Role;
}

export function publicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    emailVerified: row.email_verified_at !== null,
    accountId: row.account_id,
    role: row.role,
  };
}

const USER_COLUMNS =
  'u.id, u.account_id, u.email, u.name, u.password_hash, u.role, u.email_verified_at, u.created_at, u.updated_at, u.disabled_at, u.password_reset_at, u.phone, u.contact_notice_at';

// ---- users -----------------------------------------------------------------------------------

export function findUserByEmail(db: SqlDatabase, email: string): Promise<UserRow | null> {
  return db.prepare(`SELECT ${USER_COLUMNS} FROM users u WHERE u.email = ?1`).bind(email.toLowerCase()).first<UserRow>();
}

export function findUserById(db: SqlDatabase, id: string): Promise<UserRow | null> {
  return db.prepare(`SELECT ${USER_COLUMNS} FROM users u WHERE u.id = ?1`).bind(id).first<UserRow>();
}

export class EmailTakenError extends Error {}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Error && /UNIQUE constraint failed/i.test(err.message);
}

/** Sign-up: a new account and its owner, in one transaction (the sign-up page showed the contact notice). */
export async function createAccountWithOwner(
  db: SqlDatabase,
  input: { email: string; name: string | null; passwordHash: string; phone: string; now: number },
): Promise<UserRow> {
  const accountId = newId();
  const userId = newId();
  const email = input.email.toLowerCase();
  try {
    await db.batch([
      db
        .prepare('INSERT INTO accounts (id, name, plan, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)')
        .bind(accountId, input.name ?? email, 'free', input.now),
      db
        .prepare(
          `INSERT INTO users (id, account_id, email, name, password_hash, role, email_verified_at, created_at, updated_at, disabled_at, phone, contact_notice_at)
           VALUES (?1, ?2, ?3, ?4, ?5, 'owner', NULL, ?6, ?6, NULL, ?7, ?6)`,
        )
        .bind(userId, accountId, email, input.name, input.passwordHash, input.now, input.phone),
    ]);
  } catch (err) {
    if (isUniqueViolation(err)) throw new EmailTakenError('email taken');
    throw err;
  }
  return {
    id: userId,
    account_id: accountId,
    email,
    name: input.name,
    password_hash: input.passwordHash,
    role: 'owner',
    email_verified_at: null,
    created_at: input.now,
    updated_at: input.now,
    disabled_at: null,
    password_reset_at: null,
    phone: input.phone,
    contact_notice_at: input.now,
  };
}

export async function setPasswordHash(db: SqlDatabase, userId: string, passwordHash: string, now: number): Promise<void> {
  await db.prepare('UPDATE users SET password_hash = ?1, updated_at = ?2 WHERE id = ?3').bind(passwordHash, now, userId).run();
}

/** The person's own phone number, saved on the account page with the contact notice shown there. */
export async function setPhone(db: SqlDatabase, userId: string, phone: string, now: number): Promise<void> {
  await db.prepare('UPDATE users SET phone = ?1, contact_notice_at = ?2, updated_at = ?2 WHERE id = ?3').bind(phone, now, userId).run();
}

/** A password set through an emailed reset link: whoever chose it reads the mailbox. */
export async function markPasswordReset(db: SqlDatabase, userId: string, now: number): Promise<void> {
  await db.prepare('UPDATE users SET password_reset_at = ?1 WHERE id = ?2').bind(now, userId).run();
}

export async function markEmailVerified(db: SqlDatabase, userId: string, now: number): Promise<void> {
  await db
    .prepare('UPDATE users SET email_verified_at = ?1, updated_at = ?1 WHERE id = ?2 AND email_verified_at IS NULL')
    .bind(now, userId)
    .run();
}

/** Users of one account (for later "members" screens; the account id must come from the session). */
export async function listAccountUsers(db: SqlDatabase, accountId: string): Promise<PublicUser[]> {
  const { results } = await db
    .prepare(`SELECT ${USER_COLUMNS} FROM users u WHERE u.account_id = ?1 ORDER BY u.created_at`)
    .bind(accountId)
    .all<UserRow>();
  return results.map(publicUser);
}

// ---- sessions --------------------------------------------------------------------------------

export interface SessionWithUser {
  tokenHash: string;
  expiresAt: number;
  lastSeenAt: number;
  user: UserRow;
}

/** Creates a session and returns the token for the cookie (only its hash is stored). */
export async function createSession(db: SqlDatabase, userId: string, userAgent: string | null, now: number): Promise<string> {
  const token = newToken();
  await db
    .prepare(
      'INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at, user_agent) VALUES (?1, ?2, ?3, ?4, ?3, ?5)',
    )
    .bind(sha256Hex(token), userId, now, now + SESSION_TTL_MS, userAgent)
    .run();
  return token;
}

/** The live session for a cookie token, with its (enabled) user; null if unknown, expired or too old. */
export async function findSession(db: SqlDatabase, token: string, now: number): Promise<SessionWithUser | null> {
  const row = await db
    .prepare(
      `SELECT s.token_hash AS s_token_hash, s.expires_at AS s_expires_at, s.last_seen_at AS s_last_seen_at, ${USER_COLUMNS}
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?1 AND s.expires_at > ?2 AND s.created_at > ?3 AND u.disabled_at IS NULL`,
    )
    .bind(sha256Hex(token), now, now - SESSION_MAX_AGE_MS)
    .first<UserRow & { s_token_hash: string; s_expires_at: number; s_last_seen_at: number }>();
  if (!row) return null;
  const { s_token_hash, s_expires_at, s_last_seen_at, ...user } = row;
  return { tokenHash: s_token_hash, expiresAt: s_expires_at, lastSeenAt: s_last_seen_at, user };
}

/** Slides the session's expiry forward. */
export async function touchSession(db: SqlDatabase, tokenHash: string, now: number): Promise<void> {
  await db
    .prepare('UPDATE sessions SET last_seen_at = ?1, expires_at = ?2 WHERE token_hash = ?3')
    .bind(now, now + SESSION_TTL_MS, tokenHash)
    .run();
}

export async function deleteSessionByToken(db: SqlDatabase, token: string): Promise<boolean> {
  const result = await db.prepare('DELETE FROM sessions WHERE token_hash = ?1').bind(sha256Hex(token)).run();
  return result.meta.changes > 0;
}

/** Signs a user out everywhere, or everywhere but one session. */
export async function deleteUserSessions(db: SqlDatabase, userId: string, exceptTokenHash: string | null = null): Promise<number> {
  const result = exceptTokenHash
    ? await db.prepare('DELETE FROM sessions WHERE user_id = ?1 AND token_hash <> ?2').bind(userId, exceptTokenHash).run()
    : await db.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(userId).run();
  return result.meta.changes;
}

// ---- one-time tokens (password resets, email verifications) ----------------------------------

export async function createPasswordReset(db: SqlDatabase, userId: string, now: number): Promise<string> {
  const token = newToken();
  // Only the newest link works: older unused ones are retired.
  await db.batch([
    db.prepare('UPDATE password_resets SET used_at = ?1 WHERE user_id = ?2 AND used_at IS NULL').bind(now, userId),
    db
      .prepare('INSERT INTO password_resets (token_hash, user_id, created_at, expires_at, used_at) VALUES (?1, ?2, ?3, ?4, NULL)')
      .bind(sha256Hex(token), userId, now, now + RESET_TTL_MS),
  ]);
  return token;
}

/** The user a reset token belongs to, if it is unused and unexpired - without using it up. */
export async function peekPasswordReset(db: SqlDatabase, token: string, now: number): Promise<string | null> {
  const row = await db
    .prepare('SELECT user_id FROM password_resets WHERE token_hash = ?1 AND used_at IS NULL AND expires_at > ?2')
    .bind(sha256Hex(token), now)
    .first<{ user_id: string }>();
  return row?.user_id ?? null;
}

/** Uses up a reset token atomically; returns its user id, or null if it was not valid any more. */
export async function consumePasswordReset(db: SqlDatabase, token: string, now: number): Promise<string | null> {
  const row = await db
    .prepare(
      'UPDATE password_resets SET used_at = ?2 WHERE token_hash = ?1 AND used_at IS NULL AND expires_at > ?2 RETURNING user_id',
    )
    .bind(sha256Hex(token), now)
    .first<{ user_id: string }>();
  return row?.user_id ?? null;
}

export async function retirePasswordResets(db: SqlDatabase, userId: string, now: number): Promise<void> {
  await db.prepare('UPDATE password_resets SET used_at = ?1 WHERE user_id = ?2 AND used_at IS NULL').bind(now, userId).run();
}

export async function createEmailVerification(db: SqlDatabase, userId: string, email: string, now: number): Promise<string> {
  const token = newToken();
  await db
    .prepare(
      'INSERT INTO email_verifications (token_hash, user_id, email, created_at, expires_at, used_at) VALUES (?1, ?2, ?3, ?4, ?5, NULL)',
    )
    .bind(sha256Hex(token), userId, email.toLowerCase(), now, now + VERIFY_TTL_MS)
    .run();
  return token;
}

/** Uses up a verification token atomically; returns who and which address it confirms. */
export async function consumeEmailVerification(
  db: SqlDatabase,
  token: string,
  now: number,
): Promise<{ userId: string; email: string } | null> {
  const row = await db
    .prepare(
      'UPDATE email_verifications SET used_at = ?2 WHERE token_hash = ?1 AND used_at IS NULL AND expires_at > ?2 RETURNING user_id, email',
    )
    .bind(sha256Hex(token), now)
    .first<{ user_id: string; email: string }>();
  return row ? { userId: row.user_id, email: row.email } : null;
}

// ---- audit -----------------------------------------------------------------------------------

export type AuthEventType =
  | 'signup'
  | 'login'
  | 'login_failed'
  | 'logout'
  | 'password_reset_requested'
  | 'password_reset'
  | 'password_changed'
  | 'password_change_failed'
  | 'email_verification_sent'
  | 'email_verified'
  | 'phone_changed'
  // 🔑 passkeys (src/passkeys.ts; a passkey sign-in is 'login' / 'login_failed' with detail "passkey..."):
  | 'passkey_added'
  | 'passkey_add_failed'
  | 'passkey_renamed'
  | 'passkey_removed'
  | 'rate_limited';

export interface AuthEvent {
  type: AuthEventType;
  userId?: string | null;
  accountId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  /** A short reason code. Never a password, token or typed email. */
  detail?: string | null;
}

export async function recordEvent(db: SqlDatabase, event: AuthEvent, now: number): Promise<void> {
  await db
    .prepare(
      'INSERT INTO auth_events (created_at, type, user_id, account_id, ip, user_agent, detail) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)',
    )
    .bind(
      now,
      event.type,
      event.userId ?? null,
      event.accountId ?? null,
      event.ip ?? null,
      event.userAgent ? event.userAgent.slice(0, 256) : null,
      event.detail ?? null,
    )
    .run();
}

// ---- housekeeping ----------------------------------------------------------------------------

export const AUDIT_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;

/** Deletes expired sessions, old one-time tokens, passkey challenges past their 5 minutes, stale rate-limit rows and year-old audit events. */
export async function cleanup(db: SqlDatabase, now: number): Promise<void> {
  const dayAgo = now - 24 * 60 * 60 * 1000;
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?1 OR created_at <= ?2').bind(now, now - SESSION_MAX_AGE_MS),
    db.prepare('DELETE FROM password_resets WHERE expires_at <= ?1').bind(dayAgo),
    db.prepare('DELETE FROM email_verifications WHERE expires_at <= ?1').bind(dayAgo),
    expiredChallengesStatement(db, now),
    db.prepare('DELETE FROM rate_limits WHERE expires_at <= ?1').bind(now),
    db.prepare('DELETE FROM auth_events WHERE created_at <= ?1').bind(now - AUDIT_RETENTION_MS),
  ]);
}
