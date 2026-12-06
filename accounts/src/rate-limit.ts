// Fixed-window counters kept in the database (D1 on Cloudflare), so limits hold across Worker
// isolates. The key stored is a SHA-256 of "<bucket>:<subject>", so no email or IP sits in the table.
import { sha256Hex } from './crypto.ts';
import type { SqlDatabase } from './db.ts';

export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

const MIN = 60_000;
const HOUR = 60 * MIN;

/**
 * The limits. Generous per IP because a whole pool hall may share one address; tight per email.
 * They count every attempt in the window (successful sign-in clears its email counter).
 */
export const RATE_LIMITS = {
  loginEmail: { limit: 10, windowMs: 15 * MIN },
  loginIp: { limit: 50, windowMs: 15 * MIN },
  signupIp: { limit: 20, windowMs: HOUR },
  forgotEmail: { limit: 5, windowMs: HOUR },
  forgotIp: { limit: 20, windowMs: HOUR },
  resendUser: { limit: 5, windowMs: HOUR },
  tokenIp: { limit: 30, windowMs: 15 * MIN }, // reset / verify link submissions
  changeUser: { limit: 10, windowMs: 15 * MIN },
} satisfies Record<string, RateLimitRule>;

export type RateLimitBucket = keyof typeof RATE_LIMITS;

export interface RateLimitOutcome {
  allowed: boolean;
  /** Seconds until the window ends (only meaningful when not allowed). */
  retryAfter: number;
  /** True for the first refused attempt of a window. */
  firstBlocked: boolean;
}

function keyFor(bucket: string, subject: string): string {
  return sha256Hex(`${bucket}:${subject}`);
}

/** Counts one attempt and says whether it is within the limit. */
export async function hitRateLimit(
  db: SqlDatabase,
  bucket: RateLimitBucket,
  subject: string,
  now: number,
  rules: Record<RateLimitBucket, RateLimitRule> = RATE_LIMITS,
): Promise<RateLimitOutcome> {
  const rule = rules[bucket];
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count, expires_at) VALUES (?1, ?2, 1, ?3)
       ON CONFLICT(key) DO UPDATE SET
         count        = CASE WHEN rate_limits.expires_at <= ?2 THEN 1 ELSE rate_limits.count + 1 END,
         window_start = CASE WHEN rate_limits.expires_at <= ?2 THEN ?2 ELSE rate_limits.window_start END,
         expires_at   = CASE WHEN rate_limits.expires_at <= ?2 THEN ?3 ELSE rate_limits.expires_at END
       RETURNING count, expires_at`,
    )
    .bind(keyFor(bucket, subject), now, now + rule.windowMs)
    .first<{ count: number; expires_at: number }>();
  const count = row?.count ?? 1;
  const expiresAt = row?.expires_at ?? now + rule.windowMs;
  return {
    allowed: count <= rule.limit,
    firstBlocked: count === rule.limit + 1,
    retryAfter: Math.max(1, Math.ceil((expiresAt - now) / 1000)),
  };
}

export async function clearRateLimit(db: SqlDatabase, bucket: RateLimitBucket, subject: string): Promise<void> {
  await db.prepare('DELETE FROM rate_limits WHERE key = ?1').bind(keyFor(bucket, subject)).run();
}
