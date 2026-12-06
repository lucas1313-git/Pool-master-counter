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

/** Constant-time comparison of two byte strings of any length. */
export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
