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
const DAY = 24 * HOUR;

/**
 * The limits. Generous per IP because a whole pool hall may share one address; tight per email.
 * Per-IP limits count an IPv6 address by its /64 network (src/ip.ts).
 *
 * Sign-in has three: per IP, per email from one IP (the tight one; a successful sign-in clears it),
 * and per email in total (stops many IPs guessing one account's password). An attempt refused by
 * one limit is not counted by the ones after it, so one IP can't use up an account's total and lock
 * its owner out: the most one IP can add to it in an hour stays at or under the total.
 */
export const RATE_LIMITS = {
  loginIp: { limit: 50, windowMs: 15 * MIN },
  loginEmailIp: { limit: 10, windowMs: 15 * MIN },
  loginEmail: { limit: 60, windowMs: HOUR },
  signupIp: { limit: 20, windowMs: HOUR },
  forgotEmail: { limit: 5, windowMs: HOUR },
  forgotIp: { limit: 20, windowMs: HOUR },
  resendEmail: { limit: 5, windowMs: HOUR }, // the confirmation link sent again (no session needed)
  resendIp: { limit: 20, windowMs: HOUR },
  tokenIp: { limit: 30, windowMs: 15 * MIN }, // reset / verify link submissions
  changeUser: { limit: 10, windowMs: 15 * MIN },
  phoneUser: { limit: 10, windowMs: 15 * MIN }, // the account page's phone number saved
  // The same, per IPv6 /48 network (src/ip.ts rateLimitNetworkSubject): 65,536 /64s fit in one /48, so
  // without these a single attacker could multiply every per-IP limit above by 65,536. About four times
  // the per-IP limits: a /48 is normally one site (one pool hall, one office, one customer).
  loginNet: { limit: 200, windowMs: 15 * MIN },
  signupNet: { limit: 60, windowMs: HOUR },
  forgotNet: { limit: 60, windowMs: HOUR },
  resendNet: { limit: 60, windowMs: HOUR },
  tokenNet: { limit: 120, windowMs: 15 * MIN },

  // Spaces (shared sessions; src/spaces.ts). Per user, plus per IP where one account could be many.
  spaceCreateUser: { limit: 10, windowMs: DAY },
  spaceCreateIp: { limit: 50, windowMs: DAY },
  spaceRequestUser: { limit: 30, windowMs: HOUR }, // joining with a code / manager requests: every code tried counts
  spaceRequestIp: { limit: 100, windowMs: HOUR },
  spaceRequestNet: { limit: 400, windowMs: HOUR }, // ...per IPv6 /48
  // "Request an invitation" (a manager's email address and a player name; 2026-12-07). Checked before the
  // answer, the same for every address - a manager's, an account that isn't one, no account - so a refusal
  // says nothing about it. Plus at most 3 ever from one person to one address (space_invite_request_pairs:
  // the owner, "the same email should not be sendable more than 3 times so we avoid DOS and spam attack").
  inviteRequestNet: { limit: 100, windowMs: DAY },
  inviteRequestIp: { limit: 30, windowMs: DAY },
  inviteRequestUser: { limit: 10, windowMs: DAY },
  inviteRequestAddress: { limit: 10, windowMs: DAY }, // to one address, all requesters together
  spaceInviteUser: { limit: 50, windowMs: DAY }, // invitations by email
  spaceInviteIp: { limit: 200, windowMs: DAY },
  spaceManageUser: { limit: 120, windowMs: 10 * MIN }, // approvals, roles, removals, renames, codes, links...
  spaceWriteUser: { limit: 300, windowMs: 5 * MIN }, // document write batches
  spaceWriteIp: { limit: 1000, windowMs: 5 * MIN },
  spaceReadUser: { limit: 900, windowMs: 5 * MIN }, // polls and document reads
  spaceReadIp: { limit: 3000, windowMs: 5 * MIN },
  adminUser: { limit: 600, windowMs: 10 * MIN },
  // Clubs part 2 (src/clubs.ts). Adding a player with an email and a phone can match a player in any Club (the
  // owner's rule: both matching is the same person) - every attempt counts, matched or not.
  clubPlayerAddUser: { limit: 200, windowMs: DAY },
  clubPlayerAddIp: { limit: 600, windowMs: DAY },
  clubCandidatesUser: { limit: 600, windowMs: HOUR }, // "who might this be" - only among the players the manager sees
  clubGameUser: { limit: 300, windowMs: 10 * MIN }, // finished games recorded (a night's games, an offline queue)
  clubGameIp: { limit: 1000, windowMs: 10 * MIN },
  importCreateUser: { limit: 10, windowMs: DAY },
  importBatchUser: { limit: 400, windowMs: HOUR },
  importMergeUser: { limit: 20, windowMs: DAY },
  // an import's automatic matches (the same email AND phone as a player anywhere), one per contact pair looked up:
  // a big backup's worth a day - past it, the rest wait (the manager maps them from the candidates)
  importMatchUser: { limit: 2000, windowMs: DAY },
  importMatchIp: { limit: 6000, windowMs: DAY },
  superManagerNameUser: { limit: 20, windowMs: DAY },
  // 🔑 Passkeys (src/passkeys.ts, 2026-12-08). A challenge for anyone (the sign-in page asks for one as it opens, and
  // again every 4 minutes while it waits, for Safari's passkey offer in the email box) and a sign-in tried; per user,
  // "Add a passkey" (its password check included) and renames / removals. A passkey can't be guessed - these keep the
  // challenge table and the CPU small.
  passkeyChallengeIp: { limit: 120, windowMs: 15 * MIN },
  passkeyChallengeNet: { limit: 480, windowMs: 15 * MIN },
  passkeyLoginIp: { limit: 50, windowMs: 15 * MIN },
  passkeyLoginNet: { limit: 200, windowMs: 15 * MIN },
  passkeyRegisterUser: { limit: 20, windowMs: HOUR },
  passkeyManageUser: { limit: 60, windowMs: 15 * MIN },
  // Emails these send. Over the limit the email is skipped and the answer stays the same.
  managerNoticeSpace: { limit: 10, windowMs: DAY }, // "someone asked to be a manager", per space
  managerNoticeUser: { limit: 5, windowMs: DAY }, // ...and per person asking
  managerNoticeAdmin: { limit: 30, windowMs: DAY }, // ...and per site manager, all spaces together
  inviteEmailAddress: { limit: 3, windowMs: DAY }, // invitations to one address
  starterNoticeSpace: { limit: 20, windowMs: DAY }, // 🎱 "a manager named a game starter", to the Club's owner, per Club
  clubWaitingNoticeAdmin: { limit: 30, windowMs: DAY }, // ⏳ "a new Club waits for your approval", per super manager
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

/**
 * Counts one attempt (or `cost` of them at once: an import's automatic matches, one per contact pair) and says
 * whether it is within the limit.
 */
export async function hitRateLimit(
  db: SqlDatabase,
  bucket: RateLimitBucket,
  subject: string,
  now: number,
  rules: Record<RateLimitBucket, RateLimitRule> = RATE_LIMITS,
  cost = 1,
): Promise<RateLimitOutcome> {
  const rule = rules[bucket];
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count, expires_at) VALUES (?1, ?2, ?4, ?3)
       ON CONFLICT(key) DO UPDATE SET
         count        = CASE WHEN rate_limits.expires_at <= ?2 THEN ?4 ELSE rate_limits.count + ?4 END,
         window_start = CASE WHEN rate_limits.expires_at <= ?2 THEN ?2 ELSE rate_limits.window_start END,
         expires_at   = CASE WHEN rate_limits.expires_at <= ?2 THEN ?3 ELSE rate_limits.expires_at END
       RETURNING count, expires_at`,
    )
    .bind(keyFor(bucket, subject), now, now + rule.windowMs, cost)
    .first<{ count: number; expires_at: number }>();
  const count = row?.count ?? cost;
  const expiresAt = row?.expires_at ?? now + rule.windowMs;
  return {
    allowed: count <= rule.limit,
    firstBlocked: count > rule.limit && count - cost <= rule.limit,
    retryAfter: Math.max(1, Math.ceil((expiresAt - now) / 1000)),
  };
}

export async function clearRateLimit(db: SqlDatabase, bucket: RateLimitBucket, subject: string): Promise<void> {
  await db.prepare('DELETE FROM rate_limits WHERE key = ?1').bind(keyFor(bucket, subject)).run();
}
