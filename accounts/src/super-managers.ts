// Super managers (docs/clubs-design.md "Super managers"): they manage every Club, see every player's history,
// and can name and remove other super managers - never the last one. The code's older word is "site manager"
// (Actor.siteManager, GET /me's siteManager): the same thing.
//
// Who is one, from this database on every request (migration 0006, table super_managers):
//   * the ADMIN_EMAILS address - bootstrapped into the table the first time it qualifies, and valid only while the
//     address is still in ADMIN_EMAILS; it can't be removed through the API (the environment is the root);
//   * an account another super manager named.
// Either way the account must be enabled, its address confirmed, and its password set once through an emailed
// reset link ("Forgot password"): anyone can sign up with someone else's address and pick the password, and a
// confirmation the real owner clicks by mistake would hand them the account (pre-hijacking - security review
// 2026-12-06, finding 1). A reset proves the mailbox AND gives the password to whoever reads it.
import type { Config } from './config.ts';
import type { SqlDatabase } from './db.ts';

export type SuperManagerFields = {
  id: string;
  email: string;
  email_verified_at: number | null;
  disabled_at: number | null;
  password_reset_at: number | null;
};

function changes(result: unknown): number {
  const meta = (result as { meta?: { changes?: unknown } } | null | undefined)?.meta;
  return typeof meta?.changes === 'number' ? meta.changes : 0;
}

/** An enabled, confirmed account (what every super manager needs before the reset proof). */
function usable(user: SuperManagerFields): boolean {
  return user.email_verified_at !== null && user.disabled_at === null;
}

function inAdminEmails(config: Config, email: string): boolean {
  return config.adminEmails.includes(email.toLowerCase());
}

interface SuperManagerRow {
  source: 'env' | 'named';
}

async function rowOf(db: SqlDatabase, userId: string): Promise<SuperManagerRow | null> {
  return db.prepare('SELECT source FROM super_managers WHERE user_id = ?1').bind(userId).first<SuperManagerRow>();
}

/**
 * Whether this signed-in user is a super manager now. Reads the table (one row by key); the ADMIN_EMAILS account
 * is written into it the first time it qualifies, so the list on /admin shows it too.
 */
export async function isSuperManager(db: SqlDatabase, config: Config, user: SuperManagerFields, now: number): Promise<boolean> {
  if (!usable(user) || user.password_reset_at === null) return false;
  const row = await rowOf(db, user.id);
  if (inAdminEmails(config, user.email)) {
    if (!row) {
      await db
        .prepare("INSERT INTO super_managers (user_id, source, named_by, named_at) VALUES (?1, 'env', NULL, ?2) ON CONFLICT (user_id) DO NOTHING")
        .bind(user.id, now)
        .run();
    }
    return true;
  }
  return row !== null && row.source === 'named';
}

/**
 * A super manager by address or by name, who hasn't set their password with "Forgot password" yet: told only to
 * that account (GET /me's superManagerSetup), so /admin can say how.
 */
export async function superManagerSetupNeeded(db: SqlDatabase, config: Config, user: SuperManagerFields): Promise<boolean> {
  if (!usable(user) || user.password_reset_at !== null) return false;
  if (inAdminEmails(config, user.email)) return true;
  const row = await rowOf(db, user.id);
  return row !== null && row.source === 'named';
}

export interface SuperManagerView {
  user_id: string;
  email: string;
  name: string | null;
  source: 'env' | 'named';
  named_by: string | null;
  named_by_email: string | null;
  named_at: number;
  email_verified_at: number | null;
  disabled_at: number | null;
  password_reset_at: number | null;
}

export async function listSuperManagers(db: SqlDatabase): Promise<SuperManagerView[]> {
  const { results } = await db
    .prepare(
      `SELECT s.user_id, u.email, u.name, s.source, s.named_by, nb.email AS named_by_email, s.named_at,
         u.email_verified_at, u.disabled_at, u.password_reset_at
       FROM super_managers s JOIN users u ON u.id = s.user_id LEFT JOIN users nb ON nb.id = s.named_by
       ORDER BY s.named_at, s.user_id LIMIT 500`,
    )
    .all<SuperManagerView>();
  return results;
}

/** Whether a listed super manager's rights are switched on (enabled, confirmed, reset once; an env one still in ADMIN_EMAILS). */
export function superManagerActive(config: Config, row: SuperManagerView): boolean {
  if (row.email_verified_at === null || row.disabled_at !== null || row.password_reset_at === null) return false;
  return row.source === 'named' || inAdminEmails(config, row.email);
}

/**
 * Names the account at this address a super manager - only an existing, enabled account whose address is
 * confirmed. Returns its id when it was named just now (null otherwise: no such account, not confirmed, or one
 * already). The route answers the same either way.
 */
export async function nameSuperManager(db: SqlDatabase, email: string, namedBy: string, now: number): Promise<string | null> {
  const row = await db
    .prepare(
      `INSERT INTO super_managers (user_id, source, named_by, named_at)
       SELECT u.id, 'named', ?2, ?3 FROM users u
       WHERE u.email = ?1 AND u.email_verified_at IS NOT NULL AND u.disabled_at IS NULL
       ON CONFLICT (user_id) DO NOTHING
       RETURNING user_id`,
    )
    .bind(email.trim().toLowerCase(), namedBy, now)
    .first<{ user_id: string }>();
  return row?.user_id ?? null;
}

export type RemoveOutcome = 'removed' | 'not_found' | 'env' | 'last';

/**
 * Removes a named super manager - never one from ADMIN_EMAILS (take the address out of the setting instead), never
 * the last one whose rights are on. The check and the delete are one statement, so two removals at once can't
 * leave nobody.
 */
export async function removeSuperManager(db: SqlDatabase, config: Config, userId: string): Promise<RemoveOutcome> {
  const row = await rowOf(db, userId);
  if (!row) return 'not_found';
  if (row.source === 'env') return 'env';
  // (the others still able to act: enabled, confirmed, reset once, and an env one still in ADMIN_EMAILS -
  // the addresses are bound as one JSON list)
  const r = await db
    .prepare(
      `DELETE FROM super_managers WHERE user_id = ?1 AND source = 'named'
         AND (SELECT COUNT(*) FROM super_managers o JOIN users u ON u.id = o.user_id
              WHERE o.user_id <> ?1 AND u.disabled_at IS NULL AND u.email_verified_at IS NOT NULL AND u.password_reset_at IS NOT NULL
                AND (o.source = 'named' OR lower(u.email) IN (SELECT j.value FROM json_each(?2) AS j))) >= 1`,
    )
    .bind(userId, JSON.stringify(config.adminEmails))
    .run();
  return changes(r) >= 1 ? 'removed' : 'last';
}

/** Every super manager's address that can act now - who hears about manager requests. */
export async function activeSuperManagerEmails(db: SqlDatabase, config: Config): Promise<string[]> {
  const rows = await listSuperManagers(db);
  const out = new Set<string>(config.adminEmails);
  for (const r of rows) if (superManagerActive(config, r)) out.add(r.email.toLowerCase());
  return [...out];
}
