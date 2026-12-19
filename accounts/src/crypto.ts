// Random tokens and hashing. node:crypto is used on both runtimes (Workers provides it with the
// nodejs_compat flag), so the bytes and encodings are identical everywhere.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';

/** 32 random bytes, base64url without padding (43 characters). Used for sessions, resets, verifications. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/** A token as it comes from a cookie or a link: 43 base64url characters, nothing else. */
export function isWellFormedToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
}

/** SHA-256 of a string, hex. What we store instead of a token. */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function newId(): string {
  return randomUUID();
}

/** An id as newId() makes them (a random UUID, lower case). */
export function isId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
}

/** A space id: 18 random bytes, base64url (24 characters, 144 bits) - can't be guessed or counted. */
export function newSpaceId(): string {
  return randomBytes(18).toString('base64url');
}

export function isSpaceId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{24}$/.test(value);
}

// Invite codes: 20 Crockford base-32 characters (100 bits), easy to read out at the table (no I, L,
// O or U). Shown as XXXXX-XXXXX-XXXXX-XXXXX; typed in any case, with or without the dashes.
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const INVITE_CODE_LENGTH = 20;

export function newInviteCode(): string {
  // 256 is a multiple of 32, so every character is equally likely.
  return [...randomBytes(INVITE_CODE_LENGTH)].map((b) => CROCKFORD[b & 31]).join('');
}

/** The stored form of a typed invite code, or null if it can't be one. */
export function normaliseInviteCode(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 64) return null;
  const code = value
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  return /^[0-9A-HJKMNP-TV-Z]{20}$/.test(code) ? code : null;
}

export function formatInviteCode(code: string): string {
  return code.match(/.{1,5}/g)?.join('-') ?? code;
}

/** Constant-time comparison of two byte strings of any length. */
export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
