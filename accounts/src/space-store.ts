// All SQL for spaces: the shared datasets the app and the owner call SESSIONS ("Tuesday 8-Ball at
// Joe's"). `sessions` is the sign-in table, so here they are spaces. Members (joining with the code),
// requests, email invitations, invitation requests ("add me" to a manager), roster-name links, documents
// (the synced data) and the audit trail.
//
// Rules:
//   * every function that touches one space's rows takes the space id and filters on it; the routes
//     (src/spaces.ts) call them only after checking the signed-in user's membership in this database;
//   * a write that depends on a role checks that role again in its own SQL (authority()), so a removal,
//     demotion or deletion landing between the route's check and the write can't be stepped around;
//   * statements that belong together go in one db.batch() - one transaction on D1 and on Node.
import { Buffer } from 'node:buffer';
import { filterSql, NO_FILTER, purgeRenamesStatement, type EventFilter } from './activity.ts';
import { newId, newInviteCode, newSpaceId, sha256Hex } from './crypto.ts';
import type { SqlDatabase, SqlStatement } from './db.ts';
import { CLUB_SCOPE, clubCountedStatements, purgeGraveyardOrphans, recountStatements } from './club-store.ts';
import { importCleanupStatements } from './club-import.ts';
import { mergeJournalCleanupStatements } from './player-merges.ts';

const DAY = 24 * 60 * 60 * 1000;

// (🎱 'starter', a game starter - 2026-12-08, migration 0008: starts and scores the Club's games, no contacts or members)
export const SPACE_ROLES = ['owner', 'manager', 'starter', 'player'] as const;
export type SpaceRole = (typeof SPACE_ROLES)[number];

/** A soft-deleted space is purged this long after its deletion (until then a site manager can restore it). */
export const PURGE_AFTER_MS = 30 * DAY;
/** Deleted documents (tombstones) are forgotten this long after the deletion. */
export const TOMBSTONE_TTL_MS = 30 * DAY;
export const INVITE_TTL_MS = 14 * DAY;
/** Largest document value, as UTF-8 JSON text (a D1 row holds at most 2 MB). */
export const MAX_DOC_VALUE_BYTES = 1_500_000;
/**
 * What a document row costs against the quota on top of its value and (twice) its key: what the row and
 * its index entries really take in SQLite - the space id three times (the row, the key index, the seq
 * index), the writer's id, the numbers, the cell and page overhead. Measured at about 180-200 bytes for a
 * tiny document or a deletion (security review 2026-12-06): counting 64 let small rows fill the
 * database ~3 times faster than SPACES_TOTAL_BYTES assumed, past D1's 10 GB, where sign-in stops too.
 */
export const DOC_ROW_OVERHEAD = 256;
export const MAX_DOCS_PER_SPACE = 20_000;
export const MAX_MEMBERS_PER_SPACE = 500;
export const MAX_MEMBERSHIPS_PER_USER = 200;
export const MAX_PENDING_REQUESTS_PER_SPACE = 200;
export const MAX_PENDING_INVITES_PER_SPACE = 200;

/** Who is acting: the signed-in user, and whether ADMIN_EMAILS makes them a site manager. */
export interface Actor {
  userId: string;
  siteManager: boolean;
}

export interface SpaceRow {
  id: string;
  name: string;
  invite_code: string;
  seq: number;
  purged_seq: number;
  size_bytes: number;
  doc_count: number;
  created_by: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
  deleted_by: string | null;
  /** The Club's serial number (migration 0006): C-000001 when shown. */
  serial: number | null;
  game_count: number;
  games_bytes: number;
  /** ⏳ / ✅ / 🚫 its games and ratings (migration 0009): 'counted', 'pending' (waiting for approval), 'excluded' */
  ratings_mode: 'counted' | 'pending' | 'excluded';
  /** 🚪 "New members by code need approval" (migration 0014): 1 - a code makes a join request; 0 - in at once */
  join_approval: number;
}

const SPACE_COLUMNS =
  's.id, s.name, s.invite_code, s.seq, s.purged_seq, s.size_bytes, s.doc_count, s.created_by, s.created_at, s.updated_at, s.deleted_at, s.deleted_by, s.serial, s.game_count, s.games_bytes, s.ratings_mode, s.join_approval';

/**
 * SQL for how many Clubs count against a user's allowance (SPACES_PER_USER), the user bound at ?<user>: the live
 * Clubs they own, plus the deleted ones they CREATED until purged - not deleted ones they were handed (security
 * review 2026-12-07, finding 6: a Club handed to someone and deleted used up their allowance for 30 days).
 */
function allowanceUsed(user: number): string {
  return `((SELECT COUNT(*) FROM space_members am JOIN spaces asp ON asp.id = am.space_id
            WHERE am.user_id = ?${user} AND am.role = 'owner' AND asp.deleted_at IS NULL)
         + (SELECT COUNT(*) FROM spaces dsp WHERE dsp.created_by = ?${user} AND dsp.deleted_at IS NOT NULL))`;
}

function changes(result: unknown): number {
  const meta = (result as { meta?: { changes?: unknown } } | null | undefined)?.meta;
  return typeof meta?.changes === 'number' ? meta.changes : 0;
}

function sm(actor: Actor): number {
  return actor.siteManager ? 1 : 0;
}

/**
 * SQL that is true when the user bound at ?<me> holds one of `roles` in the space bound at ?<space>,
 * or when ?<siteManager> is 1. The roles are the code's own constants, never request input.
 */
function authority(space: number, me: number, siteManager: number, roles: readonly SpaceRole[]): string {
  for (const r of roles) if (!SPACE_ROLES.includes(r)) throw new Error('unknown role');
  const list = roles.map((r) => `'${r}'`).join(', ');
  return `(?${siteManager} = 1 OR EXISTS (SELECT 1 FROM space_members au WHERE au.space_id = ?${space} AND au.user_id = ?${me} AND au.role IN (${list})))`;
}

/** SQL that is true when the space bound at ?<space> exists and isn't deleted. */
function live(space: number): string {
  return `EXISTS (SELECT 1 FROM spaces lv WHERE lv.id = ?${space} AND lv.deleted_at IS NULL)`;
}

/**
 * Whoever approves or accepts moves a member up - a player to game starter or manager, a game starter to manager -
 * never down, never the owner.
 */
const ROLE_UPSERT = `ON CONFLICT (space_id, user_id) DO UPDATE SET
  role = CASE WHEN space_members.role = 'owner' THEN 'owner'
              WHEN excluded.role = 'manager' THEN 'manager'
              WHEN excluded.role = 'starter' AND space_members.role = 'player' THEN 'starter'
              ELSE space_members.role END,
  updated_at = excluded.updated_at`;

// ---- spaces ----------------------------------------------------------------------------------

/** A space and the user's role in it (null when not a member), deleted or not. */
export async function findSpaceWithRole(
  db: SqlDatabase,
  spaceId: string,
  userId: string,
): Promise<{ space: SpaceRow; role: SpaceRole | null } | null> {
  const row = await db
    .prepare(
      `SELECT ${SPACE_COLUMNS}, m.role AS my_role FROM spaces s
       LEFT JOIN space_members m ON m.space_id = s.id AND m.user_id = ?2
       WHERE s.id = ?1`,
    )
    .bind(spaceId, userId)
    .first<SpaceRow & { my_role: SpaceRole | null }>();
  if (!row) return null;
  const { my_role, ...space } = row;
  return { space, role: my_role };
}

/**
 * SQL that is true when the user bound at ?<user> owns a live Club still ⏳ waiting for a super manager's approval
 * (2026-12-09, the signed-in night test: "each account may have at most 1 Club waiting for approval").
 */
function ownsWaitingClub(user: number): string {
  return `EXISTS (SELECT 1 FROM space_members wm JOIN spaces ws ON ws.id = wm.space_id
                  WHERE wm.user_id = ?${user} AND wm.role = 'owner' AND ws.deleted_at IS NULL AND ws.ratings_mode = 'pending')`;
}

/**
 * Creates a space with its creator as owner - unless their allowance is used up (`maxOwned`: the live Clubs they
 * own, plus the deleted ones they created until purged), or - a ⏳ 'pending' one - they own a Club still waiting for
 * approval (ownsWaitingClub). Checked in the same statement as the insert, so parallel requests can't pass it. It
 * takes the next serial number (C-000001...), never one used before.
 */
export async function createSpace(
  db: SqlDatabase,
  /** ⏳ 'pending': its games count for ratings once a super manager approves the Club (NEW_CLUB_RATINGS) */
  input: { name: string; userId: string; now: number; maxOwned: number; ratingsMode?: 'counted' | 'pending' },
): Promise<string | null> {
  const id = newSpaceId();
  const [made] = await db.batch([
    db
      .prepare(
        `INSERT INTO spaces (id, name, invite_code, seq, purged_seq, size_bytes, doc_count, created_by, created_at, updated_at, serial, ratings_mode)
         SELECT ?1, ?2, ?3, 0, 0, 0, 0, ?4, ?5, ?5, (SELECT value + 1 FROM counters WHERE name = 'space_serial'), ?7
         WHERE ${allowanceUsed(4)} < ?6 AND (?7 <> 'pending' OR NOT ${ownsWaitingClub(4)})`,
      )
      .bind(id, input.name, newInviteCode(), input.userId, input.now, input.maxOwned, input.ratingsMode ?? 'counted'),
    db
      .prepare("UPDATE counters SET value = value + 1 WHERE name = 'space_serial' AND EXISTS (SELECT 1 FROM spaces WHERE id = ?1)")
      .bind(id),
    db
      .prepare(
        `INSERT INTO space_members (space_id, user_id, role, added_by, created_at, updated_at)
         SELECT ?1, ?2, 'owner', ?2, ?3, ?3 WHERE EXISTS (SELECT 1 FROM spaces WHERE id = ?1)`,
      )
      .bind(id, input.userId, input.now),
  ]);
  return changes(made) === 1 ? id : null;
}

/** How many Clubs count against this user's allowance (see allowanceUsed). */
export const countAllowanceUsed = (db: SqlDatabase, userId: string) => countRow(db, `SELECT ${allowanceUsed(1)} AS n`, userId);

export interface MySpaceRow {
  id: string;
  name: string;
  serial: number | null;
  role: SpaceRole;
  seq: number;
  size_bytes: number;
  doc_count: number;
  created_at: number;
  updated_at: number;
  player_name: string | null;
  member_count: number;
  /** when I came in (my membership's own date - a role changed later keeps it): the 🎉 "You joined" card's */
  joined_at: number;
}

const MY_SPACE_SELECT = `SELECT s.id, s.name, s.serial, m.role, s.seq, s.size_bytes, s.doc_count, s.created_at, s.updated_at, l.player_name,
    m.created_at AS joined_at,
    (SELECT COUNT(*) FROM space_members c WHERE c.space_id = s.id) AS member_count
  FROM space_members m JOIN spaces s ON s.id = m.space_id
  LEFT JOIN space_player_links l ON l.space_id = m.space_id AND l.user_id = m.user_id`;

/** The spaces the user is a member of (not deleted), with their role. */
export async function listMySpaces(db: SqlDatabase, userId: string): Promise<MySpaceRow[]> {
  const { results } = await db
    .prepare(`${MY_SPACE_SELECT} WHERE m.user_id = ?1 AND s.deleted_at IS NULL ORDER BY s.created_at, s.id LIMIT ?2`)
    .bind(userId, MAX_MEMBERSHIPS_PER_USER + 50)
    .all<MySpaceRow>();
  return results;
}

/** One of them, as listMySpaces has it (null when not a member, or deleted). */
export async function mySpace(db: SqlDatabase, userId: string, spaceId: string): Promise<MySpaceRow | null> {
  return db
    .prepare(`${MY_SPACE_SELECT} WHERE m.user_id = ?1 AND m.space_id = ?2 AND s.deleted_at IS NULL`)
    .bind(userId, spaceId)
    .first<MySpaceRow>();
}

export async function countRow(db: SqlDatabase, sql: string, ...values: Array<string | number>): Promise<number> {
  const row = await db.prepare(sql).bind(...values).first<{ n: number }>();
  return row?.n ?? 0;
}

export const countMembers = (db: SqlDatabase, spaceId: string) =>
  countRow(db, 'SELECT COUNT(*) AS n FROM space_members WHERE space_id = ?1', spaceId);
/**
 * The owner or a manager of a live Club - CLUB_CREATION "admins": who may create one (2026-12-08, the owner: "admins
 * can admin their clubs, they can also create clubs"; super managers too, decided by the caller). Only a Club whose
 * games ✅ count for ratings, and that someone else created (2026-12-09, the signed-in night test: owning an
 * unapproved Club - one of your own making - gave Club-creation rights forever): a Club made by the person themselves,
 * or one ⏳ waiting or 🚫 left out, gives nothing. (A Club made before created_by was kept counts as someone else's.)
 */
export async function adminOfAClub(db: SqlDatabase, userId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS ok FROM space_members m JOIN spaces s ON s.id = m.space_id AND s.deleted_at IS NULL
       WHERE m.user_id = ?1 AND m.role IN ('owner', 'manager') AND s.ratings_mode = 'counted' AND COALESCE(s.created_by, '') <> ?1
       LIMIT 1`,
    )
    .bind(userId)
    .first<{ ok: number }>();
  return row !== null;
}

/**
 * The owner or a manager of any live Club - who may import a backup (A6.3, 2026-12-09: anyone signed in could, and an
 * import's automatic matches look players up by email and phone). Not adminOfAClub's narrower rule: a backup merged
 * into a Club of one's own making still waits for approval there (⏳ Club or held import).
 */
export async function managesAnyClub(db: SqlDatabase, userId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS ok FROM space_members m JOIN spaces s ON s.id = m.space_id AND s.deleted_at IS NULL
       WHERE m.user_id = ?1 AND m.role IN ('owner', 'manager') LIMIT 1`,
    )
    .bind(userId)
    .first<{ ok: number }>();
  return row !== null;
}

/** ⏳ Whether the user owns a live Club still waiting for a super manager's approval (see ownsWaitingClub). */
export async function ownsPendingClub(db: SqlDatabase, userId: string): Promise<boolean> {
  return (await db.prepare(`SELECT ${ownsWaitingClub(1)} AS ok`).bind(userId).first<{ ok: number }>())?.ok === 1;
}

/** 🚫 "No new Clubs" (migration 0014): a super manager's brake on this account's Club creation. */
export async function noNewClubs(db: SqlDatabase, userId: string): Promise<boolean> {
  const row = await db.prepare('SELECT no_new_clubs_at FROM users WHERE id = ?1').bind(userId).first<{ no_new_clubs_at: number | null }>();
  return row !== null && row.no_new_clubs_at !== null;
}

export const countMemberships = (db: SqlDatabase, userId: string) =>
  countRow(db, 'SELECT COUNT(*) AS n FROM space_members WHERE user_id = ?1', userId);
export const countOwned = (db: SqlDatabase, userId: string) =>
  countRow(db, "SELECT COUNT(*) AS n FROM space_members WHERE user_id = ?1 AND role = 'owner'", userId);
export const countPendingRequests = (db: SqlDatabase, spaceId: string) =>
  countRow(db, "SELECT COUNT(*) AS n FROM space_requests WHERE space_id = ?1 AND status = 'pending'", spaceId);
export const countPendingInvites = (db: SqlDatabase, spaceId: string, now: number) =>
  countRow(db, "SELECT COUNT(*) AS n FROM space_invites WHERE space_id = ?1 AND status = 'pending' AND expires_at > ?2", spaceId, now);

export async function memberRole(db: SqlDatabase, spaceId: string, userId: string): Promise<SpaceRole | null> {
  const row = await db
    .prepare('SELECT role FROM space_members WHERE space_id = ?1 AND user_id = ?2')
    .bind(spaceId, userId)
    .first<{ role: SpaceRole }>();
  return row?.role ?? null;
}

export async function renameSpace(db: SqlDatabase, spaceId: string, name: string, actor: Actor, now: number): Promise<boolean> {
  const r = await db
    .prepare(`UPDATE spaces SET name = ?2, updated_at = ?3 WHERE id = ?1 AND deleted_at IS NULL AND ${authority(1, 4, 5, ['owner'])}`)
    .bind(spaceId, name, now, actor.userId, sm(actor))
    .run();
  return r.meta.changes === 1;
}

/** A new invite code (the old one stops working at once); null if the actor may not. */
export async function regenerateInviteCode(db: SqlDatabase, spaceId: string, actor: Actor, now: number): Promise<string | null> {
  const code = newInviteCode();
  const r = await db
    .prepare(
      `UPDATE spaces SET invite_code = ?2, updated_at = ?3 WHERE id = ?1 AND deleted_at IS NULL AND ${authority(1, 4, 5, ['owner', 'manager'])}`,
    )
    .bind(spaceId, code, now, actor.userId, sm(actor))
    .run();
  return r.meta.changes === 1 ? code : null;
}

/**
 * 🚪 "New members by code need approval" on or off (2026-12-09, the signed-in night test: a posted invite code let anyone
 * in) - the owner, a manager or a super manager; false if the actor may not (or the Club went).
 */
export async function setJoinApproval(db: SqlDatabase, spaceId: string, on: boolean, actor: Actor, now: number): Promise<boolean> {
  const r = await db
    .prepare(`UPDATE spaces SET join_approval = ?2, updated_at = ?3 WHERE id = ?1 AND deleted_at IS NULL AND ${authority(1, 4, 5, ['owner', 'manager'])}`)
    .bind(spaceId, on ? 1 : 0, now, actor.userId, sm(actor))
    .run();
  return r.meta.changes === 1;
}

/**
 * Soft-deletes a Club (the owner or a super manager). Its games stop counting at once - ratings, histories,
 * Leaderboards (src/club-store.ts clubCountedStatements) - and a hand-over waiting there goes.
 */
export async function softDeleteSpace(db: SqlDatabase, spaceId: string, actor: Actor, now: number, reason: string | null = null): Promise<boolean> {
  const [r] = await db.batch([
    db
      .prepare(
        `UPDATE spaces SET deleted_at = ?2, deleted_by = ?3, updated_at = ?2, deleted_reason = ?5 WHERE id = ?1 AND deleted_at IS NULL AND ${authority(1, 3, 4, ['owner'])}`,
      )
      .bind(spaceId, now, actor.userId, sm(actor), reason),
    ...clubCountedStatements(db, spaceId, 0, 'EXISTS (SELECT 1 FROM spaces dl WHERE dl.id = ?1 AND dl.deleted_at = ?2)', [now]),
    db.prepare('DELETE FROM space_handovers WHERE space_id = ?1 AND EXISTS (SELECT 1 FROM spaces dl WHERE dl.id = ?1 AND dl.deleted_at = ?2)').bind(spaceId, now),
  ]);
  return changes(r) === 1;
}

/**
 * Site managers only (the route checks): brings a soft-deleted space back before its purge - its games count again,
 * as the rule says (src/club-store.ts gameCountsSql: ⏳ / 🚫 Clubs' and 🪦 Graveyard players' don't).
 */
export async function restoreSpace(db: SqlDatabase, spaceId: string, now: number): Promise<boolean> {
  const [r] = await db.batch([
    db
      .prepare('UPDATE spaces SET deleted_at = NULL, deleted_by = NULL, deleted_reason = NULL, updated_at = ?2 WHERE id = ?1 AND deleted_at IS NOT NULL')
      .bind(spaceId, now),
    ...recountStatements(db, CLUB_SCOPE, [spaceId]),
  ]);
  return changes(r) === 1;
}

/**
 * ⏳ / ✅ / 🚫 A live Club's ratings (a super manager - the route checks): 'counted' (its games move ratings),
 * 'pending' (waiting for approval) or 'excluded' (left out) - its games counted again or not at once. False when the
 * Club is deleted or gone.
 */
export async function setRatingsMode(db: SqlDatabase, spaceId: string, mode: 'counted' | 'pending' | 'excluded', now: number): Promise<boolean> {
  const [r] = await db.batch([
    db.prepare('UPDATE spaces SET ratings_mode = ?2, updated_at = ?3 WHERE id = ?1 AND deleted_at IS NULL').bind(spaceId, mode, now),
    ...recountStatements(db, CLUB_SCOPE, [spaceId]),
  ]);
  return changes(r) === 1;
}

/**
 * 🪦 Delete now (a super manager, from the Graveyard): a deleted Club's 30 days cut short - purged at once by the nightly
 * purge's own steps (cleanupSpaces), what a very large one leaves done tonight. 'gone', 'partly', or 'not_deleted'.
 */
export async function purgeSpaceNow(db: SqlDatabase, spaceId: string, now: number): Promise<'gone' | 'partly' | 'not_deleted'> {
  const r = await db
    .prepare('UPDATE spaces SET deleted_at = ?2 WHERE id = ?1 AND deleted_at IS NOT NULL')
    .bind(spaceId, now - PURGE_AFTER_MS - 1)
    .run();
  if (changes(r) !== 1) return 'not_deleted';
  await cleanupSpaces(db, now);
  return (await db.prepare('SELECT 1 AS x FROM spaces WHERE id = ?1').bind(spaceId).first()) ? 'partly' : 'gone';
}

// ---- hand-overs that wait for the new owner ---------------------------------------------------
// (security review 2026-12-07, finding 6: a Club could be handed to a stranger - who then couldn't leave it, and
// whose allowance it used. Now the person offered it says yes first: POST /spaces/:id/transfer makes the offer,
// they accept or decline it.)

export const HANDOVER_TTL_MS = 14 * DAY;

export interface HandoverRow {
  space_id: string;
  from_user_id: string;
  to_user_id: string;
  offered_by: string | null;
  created_at: number;
  expires_at: number;
}

/**
 * Offers the Club to one of its managers or players (the owner, or a super manager on the owner's behalf): one offer
 * per Club, a new one replacing the last. Null when not allowed or the target isn't a manager or player there.
 */
export async function offerHandover(db: SqlDatabase, input: { spaceId: string; toUserId: string; actor: Actor; now: number }): Promise<HandoverRow | null> {
  const { spaceId, toUserId, actor, now } = input;
  const row = await db
    .prepare(
      `INSERT INTO space_handovers (space_id, from_user_id, to_user_id, offered_by, created_at, expires_at)
       SELECT ?1, o.user_id, ?2, ?3, ?4, ?5 FROM space_members o
       WHERE o.space_id = ?1 AND o.role = 'owner' AND o.user_id <> ?2 AND ${live(1)} AND ${authority(1, 3, 6, ['owner'])}
         AND EXISTS (SELECT 1 FROM space_members t WHERE t.space_id = ?1 AND t.user_id = ?2 AND t.role IN ('manager', 'starter', 'player'))
       ON CONFLICT (space_id) DO UPDATE SET from_user_id = excluded.from_user_id, to_user_id = excluded.to_user_id,
         offered_by = excluded.offered_by, created_at = excluded.created_at, expires_at = excluded.expires_at
       RETURNING space_id, from_user_id, to_user_id, offered_by, created_at, expires_at`,
    )
    .bind(spaceId, toUserId, actor.userId, now, now + HANDOVER_TTL_MS, sm(actor))
    .first<HandoverRow>();
  return row ?? null;
}

/** The offer waiting in a Club (still valid: unexpired, its maker still the owner, its target still a member). */
export async function handoverOf(db: SqlDatabase, spaceId: string, now: number): Promise<HandoverRow | null> {
  return db
    .prepare(
      `SELECT h.space_id, h.from_user_id, h.to_user_id, h.offered_by, h.created_at, h.expires_at FROM space_handovers h
       WHERE h.space_id = ?1 AND h.expires_at > ?2
         AND EXISTS (SELECT 1 FROM space_members o WHERE o.space_id = h.space_id AND o.user_id = h.from_user_id AND o.role = 'owner')
         AND EXISTS (SELECT 1 FROM space_members t WHERE t.space_id = h.space_id AND t.user_id = h.to_user_id AND t.role IN ('manager', 'starter', 'player'))`,
    )
    .bind(spaceId, now)
    .first<HandoverRow>();
}

/** The valid offers waiting for this user, with their Clubs (live ones). */
export async function handoversFor(db: SqlDatabase, userId: string, now: number): Promise<Array<HandoverRow & { space_name: string; serial: number | null }>> {
  const { results } = await db
    .prepare(
      `SELECT h.space_id, h.from_user_id, h.to_user_id, h.offered_by, h.created_at, h.expires_at, s.name AS space_name, s.serial
       FROM space_handovers h JOIN spaces s ON s.id = h.space_id AND s.deleted_at IS NULL
       WHERE h.to_user_id = ?1 AND h.expires_at > ?2
         AND EXISTS (SELECT 1 FROM space_members o WHERE o.space_id = h.space_id AND o.user_id = h.from_user_id AND o.role = 'owner')
         AND EXISTS (SELECT 1 FROM space_members t WHERE t.space_id = h.space_id AND t.user_id = h.to_user_id AND t.role IN ('manager', 'starter', 'player'))
       ORDER BY h.created_at DESC LIMIT 50`,
    )
    .bind(userId, now)
    .all<HandoverRow & { space_name: string; serial: number | null }>();
  return results;
}

/**
 * The person offered the Club accepts: they're the owner, the old owner a manager - in one transaction, only while
 * the offer is valid (unexpired, its maker still the owner, they still a manager or player) and their own allowance
 * has room. The owner guard ends the batch if the Club would be left without exactly one owner. Returns the old
 * owner's id, or null when nothing happened.
 */
export async function acceptHandover(db: SqlDatabase, input: { spaceId: string; userId: string; maxOwned: number; now: number }): Promise<string | null> {
  const { spaceId, userId, maxOwned, now } = input;
  const offer = await handoverOf(db, spaceId, now);
  if (!offer || offer.to_user_id !== userId) return null;
  let results: unknown[];
  try {
    results = await db.batch([
    db
      .prepare(
        `UPDATE space_members SET role = 'manager', updated_at = ?4
         WHERE space_id = ?1 AND role = 'owner' AND user_id = ?3 AND ${live(1)}
           AND EXISTS (SELECT 1 FROM space_handovers h WHERE h.space_id = ?1 AND h.to_user_id = ?2 AND h.from_user_id = ?3 AND h.expires_at > ?4)
           AND EXISTS (SELECT 1 FROM space_members t WHERE t.space_id = ?1 AND t.user_id = ?2 AND t.role IN ('manager', 'starter', 'player'))`,
      )
      .bind(spaceId, userId, offer.from_user_id, now),
    db
      .prepare(
        `UPDATE space_members SET role = 'owner', updated_at = ?3
         WHERE space_id = ?1 AND user_id = ?2 AND role IN ('manager', 'starter', 'player')
           AND NOT EXISTS (SELECT 1 FROM space_members o WHERE o.space_id = ?1 AND o.role = 'owner')
           AND ${allowanceUsed(2)} < ?4`,
      )
      .bind(spaceId, userId, now, maxOwned),
    ownerGuard(db, spaceId),
    db
      .prepare("DELETE FROM space_handovers WHERE space_id = ?1 AND EXISTS (SELECT 1 FROM space_members o WHERE o.space_id = ?1 AND o.user_id = ?2 AND o.role = 'owner')")
      .bind(spaceId, userId),
    ]);
  } catch (err) {
    // (the owner guard: the old owner stepped down but the new one couldn't step up - their allowance, or a change
    // a moment ago. Nothing happened.)
    if (err instanceof Error && /constraint failed/i.test(err.message)) return null;
    throw err;
  }
  return changes(results[0]) === 1 && changes(results[1]) === 1 ? offer.from_user_id : null;
}

/** The person offered says no, or the owner (or a super manager) takes the offer back. */
export async function dropHandover(db: SqlDatabase, input: { spaceId: string; by: 'target' | 'owner'; actor: Actor }): Promise<boolean> {
  const { spaceId, by, actor } = input;
  const r =
    by === 'target'
      ? await db.prepare('DELETE FROM space_handovers WHERE space_id = ?1 AND to_user_id = ?2').bind(spaceId, actor.userId).run()
      : await db.prepare(`DELETE FROM space_handovers WHERE space_id = ?1 AND ${authority(1, 2, 3, ['owner'])}`).bind(spaceId, actor.userId, sm(actor)).run();
  return changes(r) >= 1;
}

/** A statement that fails (NOT NULL on spaces.seq) if the space has no owner - ending its batch. */
function ownerGuard(db: SqlDatabase, spaceId: string): SqlStatement {
  return db
    .prepare(
      `UPDATE spaces SET seq = CASE WHEN EXISTS (SELECT 1 FROM space_members o WHERE o.space_id = ?1 AND o.role = 'owner')
         THEN seq ELSE NULL END WHERE id = ?1`,
    )
    .bind(spaceId);
}

/**
 * Removes a member who still has the role the caller saw (`seenRole`): a manager only by the owner or a
 * site manager, a player also by a manager. Never the owner, never the actor (that is leaving).
 */
export async function removeMember(
  db: SqlDatabase,
  spaceId: string,
  targetId: string,
  seenRole: 'manager' | 'starter' | 'player',
  actor: Actor,
  now: number,
): Promise<boolean> {
  const roles: SpaceRole[] = seenRole === 'manager' ? ['owner'] : ['owner', 'manager'];
  const target = await db.prepare('SELECT email FROM users WHERE id = ?1').bind(targetId).first<{ email: string }>();
  const [removed] = await db.batch([
    db
      .prepare(
        `DELETE FROM space_members WHERE space_id = ?1 AND user_id = ?2 AND role = ?3 AND user_id <> ?4 AND ${live(1)}
           AND ${authority(1, 4, 5, roles)}`,
      )
      .bind(spaceId, targetId, seenRole, actor.userId, sm(actor)),
    closeRequestsOfFormerMember(db, spaceId, targetId, actor.userId, now),
    ...(target ? [closeInvitesToFormerMember(db, spaceId, targetId, inviteEmailHash(target.email), actor.userId, now)] : []),
    closeInvitesOfFormerManager(db, spaceId, targetId, actor.userId, now),
  ]);
  // (at least 1, not exactly: D1 counts the roster link the foreign key deletes with the member - one member row
  // at most matches the key. Exactly 1 answered 409 on Workers after the removal had happened, and left out its
  // audit row, which joinWithCode reads: security review 2026-12-07, finding 5)
  return changes(removed) >= 1;
}

/**
 * After a removal (or leaving): the person's pending requests in that space are closed, if they are no
 * longer a member. Otherwise an old "make me a manager" request, still listed, could be approved without
 * anyone noticing it brings back - as a manager - someone who was just removed (security review
 * 2026-12-06). Since joining with the code is immediate (2026-12-07), a removed person can't use the code
 * they knew either (joinWithCode) - only a new one, or a manager letting them in.
 */
function closeRequestsOfFormerMember(db: SqlDatabase, spaceId: string, userId: string, actorId: string, now: number): SqlStatement {
  return db
    .prepare(
      `UPDATE space_requests SET status = 'superseded', decided_at = ?3, decided_by = ?4
       WHERE space_id = ?1 AND user_id = ?2 AND status = 'pending'
         AND NOT EXISTS (SELECT 1 FROM space_members m WHERE m.space_id = ?1 AND m.user_id = ?2)`,
    )
    .bind(spaceId, userId, now, actorId);
}

/**
 * After a removal: the invitations waiting for the removed person's address in that space are closed (revoked),
 * if they are no longer a member - an invitation made before the removal would otherwise bring them back by
 * itself at their next sign-in (or by Accept). One made after it is a manager's new choice (security review
 * 2026-12-07, finding 2).
 */
function closeInvitesToFormerMember(
  db: SqlDatabase,
  spaceId: string,
  userId: string,
  emailHash: string,
  actorId: string,
  now: number,
): SqlStatement {
  return db
    .prepare(
      `UPDATE space_invites SET status = 'revoked', decided_at = ?3, decided_by = ?4
       WHERE space_id = ?1 AND email_hash = ?5 AND status = 'pending'
         AND NOT EXISTS (SELECT 1 FROM space_members m WHERE m.space_id = ?1 AND m.user_id = ?2)`,
    )
    .bind(spaceId, userId, now, actorId, emailHash);
}

/**
 * When someone stops running a space (removed, made a player, or leaving): the invitations they sent there and
 * that still wait are revoked - an invitation only works while whoever sent it still owns or manages the space.
 * Otherwise a manager about to be removed could invite a second address of their own, under a roster name, and
 * be back in by itself even after the owner made a new code (security review 2026-12-07, finding 3). A hand-over
 * leaves the old owner a manager: nothing changes for them.
 */
function closeInvitesOfFormerManager(db: SqlDatabase, spaceId: string, userId: string, actorId: string, now: number): SqlStatement {
  return db
    .prepare(
      `UPDATE space_invites SET status = 'revoked', decided_at = ?3, decided_by = ?4
       WHERE space_id = ?1 AND invited_by = ?2 AND status = 'pending'
         AND NOT EXISTS (SELECT 1 FROM space_members m WHERE m.space_id = ?1 AND m.user_id = ?2 AND m.role IN ('owner', 'manager'))`,
    )
    .bind(spaceId, userId, now, actorId);
}

/**
 * Makes a (non-owner, not themselves) member a manager, a game starter or a player, from the role the caller saw:
 * to or from manager, the owner's or a site manager's; between game starter and player, a manager's too (the owner,
 * 2026-12-08: "admins can admin their clubs"). A manager made something else: the invitations they sent there and
 * that still wait are revoked (closeInvitesOfFormerManager).
 */
export async function setMemberRole(
  db: SqlDatabase,
  spaceId: string,
  targetId: string,
  role: 'manager' | 'starter' | 'player',
  actor: Actor,
  now: number,
  seenRole: 'manager' | 'starter' | 'player',
): Promise<boolean> {
  const roles: SpaceRole[] = role === 'manager' || seenRole === 'manager' ? ['owner'] : ['owner', 'manager'];
  const [changed] = await db.batch([
    db
      .prepare(
        `UPDATE space_members SET role = ?3, updated_at = ?4
         WHERE space_id = ?1 AND user_id = ?2 AND role = ?7 AND user_id <> ?5 AND ${live(1)}
           AND ${authority(1, 5, 6, roles)}`,
      )
      .bind(spaceId, targetId, role, now, actor.userId, sm(actor), seenRole),
    closeInvitesOfFormerManager(db, spaceId, targetId, actor.userId, now),
  ]);
  return changes(changed) === 1;
}

/** A member leaves. Not the owner: they transfer the space first. A manager's waiting invitations go with them. */
export async function leaveSpace(db: SqlDatabase, spaceId: string, userId: string, now: number): Promise<boolean> {
  const [left] = await db.batch([
    db.prepare("DELETE FROM space_members WHERE space_id = ?1 AND user_id = ?2 AND role <> 'owner'").bind(spaceId, userId),
    closeRequestsOfFormerMember(db, spaceId, userId, userId, now),
    closeInvitesOfFormerManager(db, spaceId, userId, userId, now),
  ]);
  // (at least 1: D1 counts the roster link deleted with the member - see removeMember. Exactly 1 answered 409 on
  // Workers for a linked member, and its "member_left" row - what keeps invitations from pulling them back in by
  // themselves - was never written)
  return changes(left) >= 1;
}

// ---- requests --------------------------------------------------------------------------------

/** 'join': let me in; 'manager': make me a manager; 'starter': make me a 🎱 game starter (2026-12-09, migration 0019). */
export type RequestKind = 'join' | 'manager' | 'starter';

export interface RequestRow {
  id: string;
  space_id: string;
  user_id: string;
  kind: RequestKind;
  status: string;
  created_at: number;
  decided_at: number | null;
}

export async function findSpaceByInviteCode(db: SqlDatabase, code: string): Promise<{ id: string; name: string; join_approval: number } | null> {
  return db
    .prepare('SELECT id, name, join_approval FROM spaces WHERE invite_code = ?1 AND deleted_at IS NULL')
    .bind(code)
    .first<{ id: string; name: string; join_approval: number }>();
}

/**
 * SQL that is true when the user bound at ?<user> was removed from the space bound at ?<space> since its code was last
 * made, and not let back in since (security review 2026-12-07, finding 1 - see joinWithCode). Read from the audit
 * trail by event order (`id`).
 */
function removedSinceCode(space: number, user: number): string {
  return `EXISTS (
             SELECT 1 FROM space_events r
             WHERE r.space_id = ?${space} AND r.target_user_id = ?${user} AND r.type = 'member_removed'
               AND r.id > COALESCE((SELECT MAX(g.id) FROM space_events g WHERE g.space_id = ?${space} AND g.type = 'invite_code_regenerated'), 0)
               AND NOT EXISTS (SELECT 1 FROM space_events b
                               WHERE b.space_id = ?${space} AND b.target_user_id = ?${user} AND b.id > r.id
                                 AND b.type IN ('invite_accepted', 'invite_request_accepted', 'request_approved')))`;
}

/** The same, asked on its own: 🚪 a Club whose code makes a join request answers someone removed as a wrong code does. */
export async function wasRemovedSinceCode(db: SqlDatabase, spaceId: string, userId: string): Promise<boolean> {
  return (await db.prepare(`SELECT ${removedSinceCode(1, 2)} AS gone`).bind(spaceId, userId).first<{ gone: number }>())?.gone === 1;
}

/**
 * Joining with the invite code (2026-12-07, the owner: "with an invite code, someone should be able to join right
 * away"): the user is a player at once - only while the code is still the space's (a code regenerated a moment
 * ago lets nobody in), the space is live and not full, and 🚪 its new members by code don't need approval (2026-12-09,
 * join_approval: then the route makes a join request instead); checked in the insert itself. Their own pending join
 * requests there (made before joining was immediate) are closed. True when they weren't a member before.
 *
 * Not someone removed from the space since its code was last made (security review 2026-12-07, finding 1): they
 * know the code - it used to let them only ask again, which a manager had to approve; now it would undo the
 * removal in one click. A new code (whoever the manager gives it to), an invitation or an emailed request a
 * manager adds lets them in again; once let back in that way, the old removal no longer counts. Read from the
 * audit trail by event order (`id`): `member_removed` (target), `invite_code_regenerated`, and the ways back in.
 */
export async function joinWithCode(
  db: SqlDatabase,
  input: { spaceId: string; code: string; userId: string; now: number },
): Promise<boolean> {
  const [joined] = await db.batch([
    db
      .prepare(
        `INSERT INTO space_members (space_id, user_id, role, added_by, created_at, updated_at)
         SELECT ?1, ?2, 'player', ?2, ?3, ?3
         WHERE EXISTS (SELECT 1 FROM spaces s WHERE s.id = ?1 AND s.invite_code = ?4 AND s.deleted_at IS NULL AND s.join_approval = 0)
           AND (SELECT COUNT(*) FROM space_members c WHERE c.space_id = ?1) < ?5
           AND NOT ${removedSinceCode(1, 2)}
         ON CONFLICT (space_id, user_id) DO NOTHING`,
      )
      .bind(input.spaceId, input.userId, input.now, input.code, MAX_MEMBERS_PER_SPACE),
    db
      .prepare(
        `UPDATE space_requests SET status = 'superseded', decided_at = ?3, decided_by = ?2
         WHERE space_id = ?1 AND user_id = ?2 AND kind = 'join' AND status = 'pending'
           AND EXISTS (SELECT 1 FROM space_members m WHERE m.space_id = ?1 AND m.user_id = ?2)`,
      )
      .bind(input.spaceId, input.userId, input.now),
  ]);
  return changes(joined) === 1;
}

/** Makes a pending request, or finds the one already pending (one per person, space and kind). */
export async function createRequest(
  db: SqlDatabase,
  input: { spaceId: string; userId: string; kind: RequestKind; now: number },
): Promise<{ request: RequestRow; created: boolean }> {
  const id = newId();
  await db
    .prepare(
      `INSERT INTO space_requests (id, space_id, user_id, kind, status, created_at) VALUES (?1, ?2, ?3, ?4, 'pending', ?5)
       ON CONFLICT (space_id, user_id, kind) WHERE status = 'pending' DO NOTHING`,
    )
    .bind(id, input.spaceId, input.userId, input.kind, input.now)
    .run();
  const request = await db
    .prepare(
      `SELECT id, space_id, user_id, kind, status, created_at, decided_at FROM space_requests
       WHERE space_id = ?1 AND user_id = ?2 AND kind = ?3 AND status = 'pending'`,
    )
    .bind(input.spaceId, input.userId, input.kind)
    .first<RequestRow>();
  if (!request) throw new Error('request vanished');
  return { request, created: request.id === id };
}

export async function findRequest(db: SqlDatabase, spaceId: string, requestId: string): Promise<RequestRow | null> {
  return db
    .prepare('SELECT id, space_id, user_id, kind, status, created_at, decided_at FROM space_requests WHERE id = ?1 AND space_id = ?2')
    .bind(requestId, spaceId)
    .first<RequestRow>();
}

/**
 * Who may decide a request: a join or 🎱 game-starter request the owner or a manager, a manager request only the owner
 * (and site managers always).
 */
export function deciders(kind: RequestKind): SpaceRole[] {
  return kind === 'manager' ? ['owner'] : ['owner', 'manager'];
}

/**
 * Approves a pending request and makes (or upgrades) the membership, in one transaction. Only once (the
 * status must still be pending), only by someone with the right role at that moment, never by the
 * person who asked, never in a deleted space.
 */
export async function approveRequest(
  db: SqlDatabase,
  request: RequestRow,
  actor: Actor,
  now: number,
  /** a "let me in": a player, or a 🎱 game starter when the one approving says so */
  joinRole: 'player' | 'starter' = 'player',
): Promise<boolean> {
  const role = request.kind === 'manager' ? 'manager' : request.kind === 'starter' ? 'starter' : joinRole;
  const statements = [
    db
      .prepare(
        `UPDATE space_requests SET status = 'approved', decided_at = ?3, decided_by = ?4
         WHERE id = ?1 AND space_id = ?2 AND status = 'pending' AND user_id <> ?4 AND ${live(2)}
           AND ${authority(2, 4, 5, deciders(request.kind))}`,
      )
      .bind(request.id, request.space_id, now, actor.userId, sm(actor)),
    db
      .prepare(
        `INSERT INTO space_members (space_id, user_id, role, added_by, created_at, updated_at)
         SELECT r.space_id, r.user_id, ?2, ?3, ?4, ?4 FROM space_requests r
         WHERE r.id = ?1 AND r.status = 'approved' AND r.decided_by = ?3 AND r.decided_at = ?4
         ${ROLE_UPSERT}`,
      )
      .bind(request.id, role, actor.userId, now),
  ];
  if (request.kind === 'manager') {
    // A manager needs no "let me in" any more - nor to be made a 🎱 game starter.
    statements.push(
      db
        .prepare(
          `UPDATE space_requests SET status = 'superseded', decided_at = ?3, decided_by = ?4
           WHERE space_id = ?1 AND user_id = ?2 AND kind IN ('join', 'starter') AND status = 'pending'
             AND EXISTS (SELECT 1 FROM space_requests r WHERE r.id = ?5 AND r.status = 'approved' AND r.decided_by = ?4 AND r.decided_at = ?3)`,
        )
        .bind(request.space_id, request.user_id, now, actor.userId, request.id),
    );
  }
  const results = await db.batch(statements);
  return changes(results[0]) === 1;
}

export async function denyRequest(db: SqlDatabase, request: RequestRow, actor: Actor, now: number): Promise<boolean> {
  const r = await db
    .prepare(
      `UPDATE space_requests SET status = 'denied', decided_at = ?3, decided_by = ?4
       WHERE id = ?1 AND space_id = ?2 AND status = 'pending' AND user_id <> ?4 AND ${live(2)}
         AND ${authority(2, 4, 5, deciders(request.kind))}`,
    )
    .bind(request.id, request.space_id, now, actor.userId, sm(actor))
    .run();
  return r.meta.changes === 1;
}

/** The person who asked takes their pending request back. */
export async function cancelRequest(db: SqlDatabase, requestId: string, userId: string, now: number): Promise<RequestRow | null> {
  return db
    .prepare(
      `UPDATE space_requests SET status = 'cancelled', decided_at = ?3, decided_by = ?2
       WHERE id = ?1 AND user_id = ?2 AND status = 'pending'
       RETURNING id, space_id, user_id, kind, status, created_at, decided_at`,
    )
    .bind(requestId, userId, now)
    .first<RequestRow>();
}

export interface PendingRequestView {
  id: string;
  kind: RequestKind;
  status: string;
  created_at: number;
  user_id: string;
  email: string;
  name: string | null;
}

/**
 * My own requests waiting in a space I'm in (2026-12-09, the signed-in night test: "a pending manager request vanishes
 * from the Club page after a reload") - the Club page's "Your request is waiting - Take back…".
 */
export async function myPendingRequestsIn(db: SqlDatabase, spaceId: string, userId: string): Promise<Array<{ id: string; kind: RequestKind; created_at: number }>> {
  const { results } = await db
    .prepare(
      `SELECT id, kind, created_at FROM space_requests WHERE space_id = ?1 AND user_id = ?2 AND status = 'pending'
       ORDER BY created_at, id LIMIT 5`,
    )
    .bind(spaceId, userId)
    .all<{ id: string; kind: RequestKind; created_at: number }>();
  return results;
}

export async function pendingRequests(db: SqlDatabase, spaceId: string): Promise<PendingRequestView[]> {
  const { results } = await db
    .prepare(
      `SELECT r.id, r.kind, r.status, r.created_at, r.user_id, u.email, u.name
       FROM space_requests r JOIN users u ON u.id = r.user_id
       WHERE r.space_id = ?1 AND r.status = 'pending' ORDER BY r.created_at, r.id LIMIT ?2`,
    )
    .bind(spaceId, MAX_PENDING_REQUESTS_PER_SPACE + 50)
    .all<PendingRequestView>();
  return results;
}

export interface MyRequestRow {
  id: string;
  kind: RequestKind;
  status: string;
  created_at: number;
  decided_at: number | null;
  space_name: string;
}

/** The user's own requests, newest first (their spaces' names, never ids: they may not be members). */
export async function listMyRequests(db: SqlDatabase, userId: string): Promise<MyRequestRow[]> {
  const { results } = await db
    .prepare(
      `SELECT r.id, r.kind, r.status, r.created_at, r.decided_at, s.name AS space_name
       FROM space_requests r JOIN spaces s ON s.id = r.space_id
       WHERE r.user_id = ?1 AND s.deleted_at IS NULL ORDER BY r.created_at DESC, r.id LIMIT 50`,
    )
    .bind(userId)
    .all<MyRequestRow>();
  return results;
}

// ---- 🔔 who came in by the code: the managers' notice ------------------------------------------
// (2026-12-09, the signed-in night test: "always notify managers in-app when someone joins with the code") - read from
// the Club's trail: member_joined "code" (in at once) and request_created "join" (asked, the Club's code needing
// approval). In the app's pages only, no email; each owner or manager marks it seen (space_members.joins_seen_at).

/** How far back the notice looks. */
export const JOIN_NOTICE_MS = 7 * DAY;

const JOIN_NOTICE_EVENTS = `((e.type = 'member_joined' AND e.detail = 'code') OR (e.type = 'request_created' AND e.detail = 'join'))`;

export interface JoinNoticeRow {
  id: number;
  created_at: number;
  type: 'member_joined' | 'request_created';
  user_id: string | null;
  email: string | null;
  name: string | null;
}

/** The ones this member hasn't marked seen, from the last 7 days, newest first (at most 50). */
export async function joinNotices(db: SqlDatabase, spaceId: string, userId: string, now: number): Promise<JoinNoticeRow[]> {
  const { results } = await db
    .prepare(
      `SELECT e.id, e.created_at, e.type, e.actor_user_id AS user_id, u.email, u.name
       FROM space_events e LEFT JOIN users u ON u.id = e.actor_user_id
       WHERE e.space_id = ?1 AND ${JOIN_NOTICE_EVENTS} AND COALESCE(e.actor_user_id, '') <> ?2
         AND e.created_at > MAX(?3, COALESCE((SELECT m.joins_seen_at FROM space_members m WHERE m.space_id = ?1 AND m.user_id = ?2), 0))
       ORDER BY e.id DESC LIMIT 50`,
    )
    .bind(spaceId, userId, now - JOIN_NOTICE_MS)
    .all<JoinNoticeRow>();
  return results;
}

/** How many each Club this user owns or manages has waiting for them (GET /spaces: a 🆕 on the Club's row). */
export async function joinNoticeCounts(db: SqlDatabase, userId: string, now: number): Promise<Map<string, number>> {
  const { results } = await db
    .prepare(
      `SELECT m.space_id, COUNT(e.id) AS n FROM space_members m
       JOIN space_events e ON e.space_id = m.space_id AND ${JOIN_NOTICE_EVENTS} AND COALESCE(e.actor_user_id, '') <> m.user_id
         AND e.created_at > MAX(?2, COALESCE(m.joins_seen_at, 0))
       WHERE m.user_id = ?1 AND m.role IN ('owner', 'manager')
       GROUP BY m.space_id`,
    )
    .bind(userId, now - JOIN_NOTICE_MS)
    .all<{ space_id: string; n: number }>();
  return new Map(results.map((r) => [r.space_id, r.n]));
}

/** ✓ Seen: the notice starts again after now, for this owner or manager. */
export async function markJoinsSeen(db: SqlDatabase, spaceId: string, userId: string, now: number): Promise<boolean> {
  const r = await db
    .prepare("UPDATE space_members SET joins_seen_at = ?3 WHERE space_id = ?1 AND user_id = ?2 AND role IN ('owner', 'manager')")
    .bind(spaceId, userId, now)
    .run();
  return r.meta.changes === 1;
}

// ---- email invitations -----------------------------------------------------------------------

/** What an invitation is kept against: no address is stored, only this. */
export function inviteEmailHash(email: string): string {
  return sha256Hex(`space-invite:${email.trim().toLowerCase()}`);
}

/** "l***@example.com": enough for the inviter's list to tell invitations apart. */
export function emailHint(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${[...local][0] ?? ''}***@${domain}`;
}

export interface InviteRow {
  id: string;
  space_id: string;
  email_hint: string;
  role: 'manager' | 'player';
  status: string;
  invited_by: string | null;
  created_at: number;
  expires_at: number;
  /** The roster name the invitee will be linked to once they're in (migration 0004), or null. */
  player_name: string | null;
}

const INVITE_COLUMNS = 'id, space_id, email_hint, role, status, invited_by, created_at, expires_at, player_name';

/**
 * Invites an address (or renews the pending invitation for it): a manager invitation only by the owner
 * or a site manager, a player invitation also by a manager. Null if the actor may not. `playerName`: the
 * roster name they'll be linked to (➕ from the session's contacts); renewing without one keeps the old one.
 */
export async function upsertInvite(
  db: SqlDatabase,
  input: { spaceId: string; email: string; role: 'manager' | 'starter' | 'player'; actor: Actor; now: number; playerName?: string | null },
): Promise<InviteRow | null> {
  const roles: SpaceRole[] = input.role === 'manager' ? ['owner'] : ['owner', 'manager'];
  const hash = inviteEmailHash(input.email);
  // A pending MANAGER invitation is only renewed or changed by someone who may invite managers: a
  // manager inviting the same address as a player leaves it as it is (or they could undo the owner's).
  const r = await db
    .prepare(
      `INSERT INTO space_invites (id, space_id, email_hash, email_hint, role, status, invited_by, created_at, expires_at, player_name)
       SELECT ?1, ?2, ?3, ?4, ?5, 'pending', ?6, ?7, ?8, ?10 WHERE ${live(2)} AND ${authority(2, 6, 9, roles)}
       ON CONFLICT (space_id, email_hash) WHERE status = 'pending' DO UPDATE SET
         email_hint = excluded.email_hint, role = excluded.role, invited_by = excluded.invited_by,
         created_at = excluded.created_at, expires_at = excluded.expires_at,
         player_name = COALESCE(excluded.player_name, space_invites.player_name)
       WHERE space_invites.role <> 'manager' OR ${authority(2, 6, 9, ['owner'])}`,
    )
    .bind(
      newId(),
      input.spaceId,
      hash,
      emailHint(input.email),
      input.role,
      input.actor.userId,
      input.now,
      input.now + INVITE_TTL_MS,
      sm(input.actor),
      input.playerName ?? null,
    )
    .run();
  const invite = await db
    .prepare(`SELECT ${INVITE_COLUMNS} FROM space_invites WHERE space_id = ?1 AND email_hash = ?2 AND status = 'pending'`)
    .bind(input.spaceId, hash)
    .first<InviteRow>();
  // Nothing written and nothing pending: the actor lost the right (or the space went) in the meantime.
  return r.meta.changes === 1 || invite ? invite : null;
}

export async function findInviteInSpace(db: SqlDatabase, spaceId: string, inviteId: string): Promise<InviteRow | null> {
  return db
    .prepare(`SELECT ${INVITE_COLUMNS} FROM space_invites WHERE id = ?1 AND space_id = ?2`)
    .bind(inviteId, spaceId)
    .first<InviteRow>();
}

export async function pendingInvites(db: SqlDatabase, spaceId: string, now: number): Promise<InviteRow[]> {
  const { results } = await db
    .prepare(
      `SELECT ${INVITE_COLUMNS} FROM space_invites WHERE space_id = ?1 AND status = 'pending' AND expires_at > ?2
       ORDER BY created_at, id LIMIT ?3`,
    )
    .bind(spaceId, now, MAX_PENDING_INVITES_PER_SPACE + 50)
    .all<InviteRow>();
  return results;
}

/** Revokes a pending invitation that still has the role the caller saw (manager invitations: owner only). */
export async function revokeInvite(
  db: SqlDatabase,
  invite: InviteRow,
  actor: Actor,
  now: number,
): Promise<boolean> {
  const roles: SpaceRole[] = invite.role === 'manager' ? ['owner'] : ['owner', 'manager'];
  const r = await db
    .prepare(
      `UPDATE space_invites SET status = 'revoked', decided_at = ?3, decided_by = ?4
       WHERE id = ?1 AND space_id = ?2 AND status = 'pending' AND role = ?6 AND ${live(2)} AND ${authority(2, 4, 5, roles)}`,
    )
    .bind(invite.id, invite.space_id, now, actor.userId, sm(actor), invite.role)
    .run();
  return r.meta.changes === 1;
}

export interface MyInviteRow {
  id: string;
  role: 'manager' | 'player';
  created_at: number;
  expires_at: number;
  space_name: string;
}

/** The pending invitations for an address (the caller passes the signed-in user's confirmed address). */
export async function listInvitesForEmail(db: SqlDatabase, email: string, now: number): Promise<MyInviteRow[]> {
  const { results } = await db
    .prepare(
      `SELECT i.id, i.role, i.created_at, i.expires_at, s.name AS space_name
       FROM space_invites i JOIN spaces s ON s.id = i.space_id
       WHERE i.email_hash = ?1 AND i.status = 'pending' AND i.expires_at > ?2 AND s.deleted_at IS NULL
       ORDER BY i.created_at DESC, i.id LIMIT 100`,
    )
    .bind(inviteEmailHash(email), now)
    .all<MyInviteRow>();
  return results;
}

/** A pending, unexpired invitation for this address, in a live space - or null. */
export async function findInviteForEmail(db: SqlDatabase, inviteId: string, email: string, now: number): Promise<InviteRow | null> {
  return db
    .prepare(
      `SELECT ${INVITE_COLUMNS} FROM space_invites i
       WHERE i.id = ?1 AND i.email_hash = ?2 AND i.status = 'pending' AND i.expires_at > ?3
         AND EXISTS (SELECT 1 FROM spaces s WHERE s.id = i.space_id AND s.deleted_at IS NULL)`,
    )
    .bind(inviteId, inviteEmailHash(email), now)
    .first<InviteRow>();
}

/**
 * Accepts an invitation for the user's own (confirmed) address: the membership is made (or a player
 * upgraded by a manager invitation) in the same transaction, and their pending requests it answers are closed.
 * An invitation that names a roster player links them to it - if they aren't linked to a name yet and nobody
 * else in the space has that one (never a refusal: they're in either way). `linked` says whether it was.
 */
export async function acceptInvite(
  db: SqlDatabase,
  inviteId: string,
  user: { id: string; email: string },
  now: number,
): Promise<{ ok: boolean; linked: boolean }> {
  const hash = inviteEmailHash(user.email);
  const results = await db.batch([
    db
      .prepare(
        `UPDATE space_invites SET status = 'accepted', decided_at = ?3, decided_by = ?4
         WHERE id = ?1 AND email_hash = ?2 AND status = 'pending' AND expires_at > ?3
           AND EXISTS (SELECT 1 FROM spaces lv WHERE lv.id = space_invites.space_id AND lv.deleted_at IS NULL)`,
      )
      .bind(inviteId, hash, now, user.id),
    db
      .prepare(
        `INSERT INTO space_members (space_id, user_id, role, added_by, created_at, updated_at)
         SELECT i.space_id, ?2, i.role, i.invited_by, ?3, ?3 FROM space_invites i
         WHERE i.id = ?1 AND i.status = 'accepted' AND i.decided_by = ?2 AND i.decided_at = ?3
         ${ROLE_UPSERT}`,
      )
      .bind(inviteId, user.id, now),
    db
      .prepare(
        `UPDATE space_requests SET status = 'superseded', decided_at = ?3, decided_by = ?2
         WHERE user_id = ?2 AND status = 'pending'
           AND space_id = (SELECT i.space_id FROM space_invites i WHERE i.id = ?1 AND i.status = 'accepted' AND i.decided_by = ?2 AND i.decided_at = ?3)
           AND (kind = 'join' OR (SELECT i.role FROM space_invites i WHERE i.id = ?1) = 'manager')`,
      )
      .bind(inviteId, user.id, now),
    // (NOCASE: the comparison the unique index on the space's names makes)
    db
      .prepare(
        `INSERT INTO space_player_links (space_id, user_id, player_name, linked_by, created_at)
         SELECT i.space_id, ?2, i.player_name, i.invited_by, ?3 FROM space_invites i
         WHERE i.id = ?1 AND i.status = 'accepted' AND i.decided_by = ?2 AND i.decided_at = ?3 AND i.player_name IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM space_player_links l
                           WHERE l.space_id = i.space_id AND (l.user_id = ?2 OR l.player_name = i.player_name COLLATE NOCASE))`,
      )
      .bind(inviteId, user.id, now),
  ]);
  return { ok: changes(results[0]) === 1, linked: changes(results[3]) === 1 };
}

/**
 * The invitations that become memberships by themselves for this signed-in user (their confirmed address):
 * PLAYER invitations, pending, unexpired, in live spaces - except a space they left, or whose invitation they
 * declined, before (a person who walked out isn't pulled back in by a new invitation: that one waits in
 * GET /spaces/invites). A MANAGER invitation always waits there for its Accept (security review 2026-12-07,
 * finding 6: anyone whose address a Club owner knew became a manager by themselves - and an address invitation
 * requests reach; the owner wanted players added "directly", so player invitations stay automatic).
 */
export async function invitesToJoin(db: SqlDatabase, user: { id: string; email: string }, now: number): Promise<InviteRow[]> {
  const { results } = await db
    .prepare(
      `SELECT ${INVITE_COLUMNS} FROM space_invites i
       WHERE i.email_hash = ?1 AND i.status = 'pending' AND i.expires_at > ?2 AND i.role = 'player'
         AND EXISTS (SELECT 1 FROM spaces s WHERE s.id = i.space_id AND s.deleted_at IS NULL)
         AND NOT EXISTS (SELECT 1 FROM space_events e
                         WHERE e.space_id = i.space_id AND e.actor_user_id = ?3 AND e.type IN ('member_left', 'invite_declined'))
       ORDER BY i.created_at, i.id LIMIT 50`,
    )
    .bind(inviteEmailHash(user.email), now, user.id)
    .all<InviteRow>();
  return results;
}

export async function declineInvite(db: SqlDatabase, inviteId: string, user: { id: string; email: string }, now: number): Promise<boolean> {
  const r = await db
    .prepare(
      `UPDATE space_invites SET status = 'declined', decided_at = ?3, decided_by = ?4
       WHERE id = ?1 AND email_hash = ?2 AND status = 'pending'`,
    )
    .bind(inviteId, inviteEmailHash(user.email), now, user.id)
    .run();
  return r.meta.changes === 1;
}

// ---- invitation requests: "add me to one of your sessions" -----------------------------------
//
// (2026-12-07, the owner: "a button to request an invitation from the manager, with an input for his email, and
// the name of the new player. the email should have a direct link for the manager to click, that would add this
// player to the session. the same email should not be sendable more than 3 times") A row for every request,
// whatever the address is (see migrations/0004); only the addressed manager, signed in, opens or answers it,
// by the token of the emailed link - never by its id (the id is the requester's, to take it back).

/** Requests from one person to one address, ever. */
export const MAX_INVITE_REQUESTS_PER_PAIR = 3;
export const INVITE_REQUEST_TTL_MS = 14 * DAY;

/** What a request is kept against: SHA-256 of "invite-request:" + the lower-cased address. */
export function inviteRequestEmailHash(email: string): string {
  return sha256Hex(`invite-request:${email.trim().toLowerCase()}`);
}

export interface InviteRequestRow {
  id: string;
  requester_user_id: string;
  email_hint: string;
  manager_user_id: string | null;
  player_name: string;
  status: string;
  created_at: number;
  expires_at: number;
  decided_at: number | null;
  space_id: string | null;
}

const INVITE_REQUEST_RETURNING =
  'id, requester_user_id, email_hint, manager_user_id, player_name, status, created_at, expires_at, decided_at, space_id';
const INVITE_REQUEST_COLUMNS = INVITE_REQUEST_RETURNING.split(', ').map((col) => `r.${col}`).join(', ');

/** How many requests this person has sent to this address (by its hash) so far. */
export async function inviteRequestAttempts(db: SqlDatabase, requesterId: string, emailHash: string): Promise<number> {
  return countRow(
    db,
    'SELECT COALESCE(MAX(attempts), 0) AS n FROM space_invite_request_pairs WHERE requester_user_id = ?1 AND manager_email_hash = ?2',
    requesterId,
    emailHash,
  );
}

/** Counts one more request from this person to this address - unless they're at the maximum (false then). */
export async function countInviteRequestAttempt(db: SqlDatabase, requesterId: string, emailHash: string, now: number): Promise<boolean> {
  const row = await db
    .prepare(
      `INSERT INTO space_invite_request_pairs (requester_user_id, manager_email_hash, attempts, first_at, last_at) VALUES (?1, ?2, 1, ?3, ?3)
       ON CONFLICT (requester_user_id, manager_email_hash) DO UPDATE SET attempts = attempts + 1, last_at = excluded.last_at
       WHERE space_invite_request_pairs.attempts < ?4
       RETURNING attempts`,
    )
    .bind(requesterId, emailHash, now, MAX_INVITE_REQUESTS_PER_PAIR)
    .first<{ attempts: number }>();
  return row !== null;
}

/** Stores a request (status pending, no manager yet - that's looked up after the answer). Returns its id. */
export async function createInviteRequest(
  db: SqlDatabase,
  input: { requesterId: string; managerEmail: string; playerName: string; tokenHash: string; now: number },
): Promise<string> {
  const id = newId();
  await db
    .prepare(
      `INSERT INTO space_invite_requests (id, requester_user_id, manager_email_hash, email_hint, manager_user_id, player_name, token_hash, status, created_at, expires_at)
       VALUES (?1, ?2, ?3, ?4, NULL, ?5, ?6, 'pending', ?7, ?8)`,
    )
    .bind(
      id,
      input.requesterId,
      inviteRequestEmailHash(input.managerEmail),
      emailHint(input.managerEmail),
      input.playerName,
      input.tokenHash,
      input.now,
      input.now + INVITE_REQUEST_TTL_MS,
    )
    .run();
  return id;
}

/** The account at this address if it is confirmed, enabled, and owns or manages at least one live space. */
export async function findSessionManagerByEmail(db: SqlDatabase, email: string): Promise<{ id: string; email: string } | null> {
  return db
    .prepare(
      `SELECT u.id, u.email FROM users u
       WHERE u.email = ?1 AND u.email_verified_at IS NOT NULL AND u.disabled_at IS NULL
         AND EXISTS (SELECT 1 FROM space_members m JOIN spaces s ON s.id = m.space_id
                     WHERE m.user_id = u.id AND m.role IN ('owner', 'manager') AND s.deleted_at IS NULL)`,
    )
    .bind(email.trim().toLowerCase())
    .first<{ id: string; email: string }>();
}

/** The request is for this manager now (they get the email): only they can open or answer it. */
export async function addressInviteRequest(db: SqlDatabase, id: string, managerId: string): Promise<boolean> {
  const r = await db
    .prepare("UPDATE space_invite_requests SET manager_user_id = ?2 WHERE id = ?1 AND manager_user_id IS NULL AND status = 'pending'")
    .bind(id, managerId)
    .run();
  return r.meta.changes === 1;
}

/** A pending, unexpired request behind this token, addressed to this manager - or null (one answer for all else). */
export async function findInviteRequestForManager(
  db: SqlDatabase,
  tokenHash: string,
  managerId: string,
  now: number,
): Promise<(InviteRequestRow & { requester_email: string }) | null> {
  return db
    .prepare(
      `SELECT ${INVITE_REQUEST_COLUMNS}, u.email AS requester_email FROM space_invite_requests r JOIN users u ON u.id = r.requester_user_id
       WHERE r.token_hash = ?1 AND r.manager_user_id = ?2 AND r.status = 'pending' AND r.expires_at > ?3`,
    )
    .bind(tokenHash, managerId, now)
    .first<InviteRequestRow & { requester_email: string }>();
}

export interface ManagedSpaceRow {
  id: string;
  name: string;
  role: SpaceRole;
  /** 1 when the given person is in it already. */
  has_member: number;
}

/** The live spaces this user owns or manages (oldest first), and whether `otherId` is a member of each. */
export async function managedSpaces(db: SqlDatabase, userId: string, otherId: string): Promise<ManagedSpaceRow[]> {
  const { results } = await db
    .prepare(
      `SELECT s.id, s.name, m.role,
         EXISTS (SELECT 1 FROM space_members o WHERE o.space_id = s.id AND o.user_id = ?2) AS has_member
       FROM space_members m JOIN spaces s ON s.id = m.space_id
       WHERE m.user_id = ?1 AND m.role IN ('owner', 'manager') AND s.deleted_at IS NULL
       ORDER BY s.created_at, s.id LIMIT ?3`,
    )
    .bind(userId, otherId, MAX_MEMBERSHIPS_PER_USER + 50)
    .all<ManagedSpaceRow>();
  return results;
}

/**
 * The addressed manager adds the requester to a space they own or manage, as a player, linked to the name they
 * asked for - in one transaction, once (the request must still be pending, unexpired, theirs, the space live and
 * their role there owner or manager at this moment). The link is made unless another member has that name (they're
 * in either way); someone already in the space keeps their role. False when nothing happened.
 */
export async function acceptInviteRequest(
  db: SqlDatabase,
  input: { tokenHash: string; managerId: string; spaceId: string; now: number },
): Promise<{ ok: boolean; linked: boolean }> {
  const { tokenHash, managerId, spaceId, now } = input;
  const accepted = `SELECT r.requester_user_id FROM space_invite_requests r
    WHERE r.token_hash = ?1 AND r.status = 'accepted' AND r.decided_by = ?2 AND r.decided_at = ?3 AND r.space_id = ?4`;
  const results = await db.batch([
    db
      .prepare(
        `UPDATE space_invite_requests SET status = 'accepted', decided_at = ?3, decided_by = ?2, space_id = ?4
         WHERE token_hash = ?1 AND manager_user_id = ?2 AND status = 'pending' AND expires_at > ?3 AND requester_user_id <> ?2
           AND ${live(4)} AND ${authority(4, 2, 5, ['owner', 'manager'])}`,
      )
      .bind(tokenHash, managerId, now, spaceId, 0),
    db
      .prepare(
        `INSERT INTO space_members (space_id, user_id, role, added_by, created_at, updated_at)
         SELECT ?4, (${accepted}), 'player', ?2, ?3, ?3 WHERE EXISTS (${accepted})
         ON CONFLICT (space_id, user_id) DO NOTHING`,
      )
      .bind(tokenHash, managerId, now, spaceId),
    db
      .prepare(
        `INSERT INTO space_player_links (space_id, user_id, player_name, linked_by, created_at)
         SELECT ?4, r.requester_user_id, r.player_name, ?2, ?3 FROM space_invite_requests r
         WHERE r.token_hash = ?1 AND r.status = 'accepted' AND r.decided_by = ?2 AND r.decided_at = ?3 AND r.space_id = ?4
           AND NOT EXISTS (SELECT 1 FROM space_player_links l
                           WHERE l.space_id = ?4 AND l.player_name = r.player_name COLLATE NOCASE AND l.user_id <> r.requester_user_id)
         ON CONFLICT (space_id, user_id) DO UPDATE SET
           player_name = excluded.player_name, linked_by = excluded.linked_by, created_at = excluded.created_at`,
      )
      .bind(tokenHash, managerId, now, spaceId),
    db
      .prepare(
        `UPDATE space_requests SET status = 'superseded', decided_at = ?3, decided_by = ?2
         WHERE space_id = ?4 AND kind = 'join' AND status = 'pending' AND user_id = (${accepted})`,
      )
      .bind(tokenHash, managerId, now, spaceId),
  ]);
  return { ok: changes(results[0]) === 1, linked: changes(results[2]) === 1 };
}

/** The addressed manager says no. Returns the request, or null (not theirs / not pending / expired). */
export async function declineInviteRequest(db: SqlDatabase, tokenHash: string, managerId: string, now: number): Promise<InviteRequestRow | null> {
  return db
    .prepare(
      `UPDATE space_invite_requests SET status = 'declined', decided_at = ?3, decided_by = ?2
       WHERE token_hash = ?1 AND manager_user_id = ?2 AND status = 'pending' AND expires_at > ?3
       RETURNING ${INVITE_REQUEST_RETURNING}`,
    )
    .bind(tokenHash, managerId, now)
    .first<InviteRequestRow>();
}

/** The person who asked takes their pending request back (by its id - theirs only). */
export async function cancelInviteRequest(db: SqlDatabase, id: string, requesterId: string, now: number): Promise<InviteRequestRow | null> {
  return db
    .prepare(
      `UPDATE space_invite_requests SET status = 'cancelled', decided_at = ?3, decided_by = ?2
       WHERE id = ?1 AND requester_user_id = ?2 AND status = 'pending'
       RETURNING ${INVITE_REQUEST_RETURNING}`,
    )
    .bind(id, requesterId, now)
    .first<InviteRequestRow>();
}

/** The requester's own requests, newest first (the address only as its hint; never the manager's account). */
export async function listMyInviteRequests(db: SqlDatabase, requesterId: string): Promise<Array<InviteRequestRow & { space_name: string | null }>> {
  const { results } = await db
    .prepare(
      `SELECT ${INVITE_REQUEST_COLUMNS}, s.name AS space_name FROM space_invite_requests r
       LEFT JOIN spaces s ON s.id = r.space_id AND s.deleted_at IS NULL AND r.status = 'accepted'
       WHERE r.requester_user_id = ?1 ORDER BY r.created_at DESC, r.id LIMIT 50`,
    )
    .bind(requesterId)
    .all<InviteRequestRow & { space_name: string | null }>();
  return results;
}

// ---- roster-name links -----------------------------------------------------------------------

export class PlayerNameTakenError extends Error {}

/** Links a member to a roster player name (owner, managers, site managers). False if not allowed / not a member. */
export async function setPlayerLink(
  db: SqlDatabase,
  spaceId: string,
  userId: string,
  playerName: string,
  actor: Actor,
  now: number,
): Promise<boolean> {
  try {
    const r = await db
      .prepare(
        `INSERT INTO space_player_links (space_id, user_id, player_name, linked_by, created_at)
         SELECT ?1, ?2, ?3, ?4, ?5 WHERE ${live(1)} AND ${authority(1, 4, 6, ['owner', 'manager'])}
           AND EXISTS (SELECT 1 FROM space_members m WHERE m.space_id = ?1 AND m.user_id = ?2)
         ON CONFLICT (space_id, user_id) DO UPDATE SET
           player_name = excluded.player_name, linked_by = excluded.linked_by, created_at = excluded.created_at`,
      )
      .bind(spaceId, userId, playerName, actor.userId, now, sm(actor))
      .run();
    return r.meta.changes === 1;
  } catch (err) {
    if (err instanceof Error && /UNIQUE constraint failed/i.test(err.message)) throw new PlayerNameTakenError('taken');
    throw err;
  }
}

export async function removePlayerLink(db: SqlDatabase, spaceId: string, userId: string, actor: Actor): Promise<boolean> {
  const r = await db
    .prepare(`DELETE FROM space_player_links WHERE space_id = ?1 AND user_id = ?2 AND ${live(1)} AND ${authority(1, 3, 4, ['owner', 'manager'])}`)
    .bind(spaceId, userId, actor.userId, sm(actor))
    .run();
  return r.meta.changes === 1;
}

export interface MemberView {
  user_id: string;
  email: string;
  name: string | null;
  role: SpaceRole;
  created_at: number;
  player_name: string | null;
}

export async function spaceMembers(db: SqlDatabase, spaceId: string): Promise<MemberView[]> {
  const { results } = await db
    .prepare(
      `SELECT m.user_id, u.email, u.name, m.role, m.created_at, l.player_name
       FROM space_members m JOIN users u ON u.id = m.user_id
       LEFT JOIN space_player_links l ON l.space_id = m.space_id AND l.user_id = m.user_id
       WHERE m.space_id = ?1
       ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, m.created_at, m.user_id
       LIMIT ?2`,
    )
    .bind(spaceId, MAX_MEMBERS_PER_SPACE + 50)
    .all<MemberView>();
  return results;
}

/**
 * Whether a member is on the Club's player list (2026-12-09, the signed-in night test: "a member who is off the roster
 * should see 'ask a manager'"): an active, held place there for the player linked to their account, or for the roster
 * name their membership is linked to.
 */
export async function memberOnRoster(db: SqlDatabase, spaceId: string, userId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT EXISTS (
         SELECT 1 FROM club_players cp LEFT JOIN players p ON p.id = cp.player_id
         WHERE cp.space_id = ?1 AND cp.active = 1 AND cp.pending_since IS NULL AND cp.left_at IS NULL
           AND (p.user_id = ?2
                OR cp.name = (SELECT l.player_name FROM space_player_links l WHERE l.space_id = ?1 AND l.user_id = ?2) COLLATE NOCASE)
       ) AS yes`,
    )
    .bind(spaceId, userId)
    .first<{ yes: number }>();
  return row?.yes === 1;
}

export async function playerNameOf(db: SqlDatabase, spaceId: string, userId: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT player_name FROM space_player_links WHERE space_id = ?1 AND user_id = ?2')
    .bind(spaceId, userId)
    .first<{ player_name: string }>();
  return row?.player_name ?? null;
}

// ---- documents (the synced data) -------------------------------------------------------------

export interface DocMeta {
  key: string;
  version: number;
  seq: number;
  size: number;
  deleted: boolean;
  updatedAt: number;
}

export interface DocWithValue extends DocMeta {
  /** The stored JSON text; null for a deleted document. */
  value: string | null;
}

interface DocMetaRow {
  doc_key: string;
  version: number;
  seq: number;
  size: number;
  deleted: number;
  updated_at: number;
}

const META_COLUMNS = 'doc_key, version, seq, size, deleted, updated_at';

function toMeta(r: DocMetaRow): DocMeta {
  return { key: r.doc_key, version: r.version, seq: r.seq, size: r.size, deleted: r.deleted === 1, updatedAt: r.updated_at };
}

/**
 * What a document counts against the quota: its value's UTF-8 bytes (none when deleted) + its key twice
 * (the row and the primary-key index each hold it; keys are ASCII) + the row's overhead.
 */
export function docSize(key: string, valueBytes: number | null): number {
  return (valueBytes ?? 0) + 2 * key.length + DOC_ROW_OVERHEAD;
}

export function utf8Bytes(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

/** Versions etc. of some documents (never their values). One bound JSON list: D1 allows 100 parameters. */
export async function docMeta(db: SqlDatabase, spaceId: string, keys: string[]): Promise<Map<string, DocMeta>> {
  const { results } = await db
    .prepare(
      `SELECT ${META_COLUMNS} FROM space_docs WHERE space_id = ?1 AND doc_key IN (SELECT j.value FROM json_each(?2) AS j)`,
    )
    .bind(spaceId, JSON.stringify(keys))
    .all<DocMetaRow>();
  return new Map(results.map((r) => [r.doc_key, toMeta(r)]));
}

/** Some documents with their values. */
export async function docValues(db: SqlDatabase, spaceId: string, keys: string[]): Promise<Map<string, DocWithValue>> {
  if (keys.length === 0) return new Map();
  const { results } = await db
    .prepare(
      `SELECT ${META_COLUMNS}, value FROM space_docs WHERE space_id = ?1 AND doc_key IN (SELECT j.value FROM json_each(?2) AS j)`,
    )
    .bind(spaceId, JSON.stringify(keys))
    .all<DocMetaRow & { value: string | null }>();
  return new Map(results.map((r) => [r.doc_key, { ...toMeta(r), value: r.value }]));
}

/**
 * Managers-only documents (2026-12-06, the owner: contacts and camera samples "stored online but readable
 * ONLY by the session's owner, managers and site managers"): a key starting with this prefix is never
 * listed for, nor sent to, a player - not in changes (values, keys, tombstones), and docs/get answers it
 * as `missing` whether it exists or not. A big value's parts (`<key>:part:<gen>:<i>`) start with their
 * key, so they're managers-only too. Writes are managers-only for every document anyway.
 */
export const PRIVATE_DOC_PREFIX = 'private:';

export function isPrivateDocKey(key: string): boolean {
  return key.startsWith(PRIVATE_DOC_PREFIX);
}

/**
 * 🎱 What a game starter may write (2026-12-09, the signed-in night test: a starter overwrote the Club's shared stats,
 * ratings and history documents): the scoreboard's state and the day each player was first added - what their board
 * saves while it runs a night (racks, players added, games ended). The Club's stats, ratings, 🪦 graveyard, report
 * archive and history documents - everything else - are its owner's and managers'. The checks of their shape and
 * size: src/spaces.ts starterOpProblem; a game starter's device sends nothing else (js/cloud-sync.js STARTER_DOCS).
 */
export const STARTER_DOC_KEYS: readonly string[] = ['poolMasterCounter.state.v2', 'poolMasterCounter.playerAdded.v1'];

/**
 * 🎱 Each virtual table's board (2026-12-09, src/club-tables.ts): Table 1's is the scoreboard's own document, Table 2's
 * and on are `poolMasterCounter.state.v2.t2`... (js/cloud-sync.js boardDoc) - the same board, the same checks.
 */
export const TABLE_BOARD_DOC_RE = /^poolMasterCounter\.state\.v2\.t([2-9]|[1-4]\d|50)$/;

export function isBoardDocKey(key: string): boolean {
  return key === 'poolMasterCounter.state.v2' || TABLE_BOARD_DOC_RE.test(key);
}

export function isStarterDocKey(key: string): boolean {
  return STARTER_DOC_KEYS.includes(key) || TABLE_BOARD_DOC_RE.test(key);
}

/** A big value's part (`<key>:part:<gen>:<i>`) of one of the game starters' documents - theirs to delete, never to write. */
export function isStarterDocPart(key: string): boolean {
  const m = /^(.+):part:[A-Za-z0-9]{8,32}:\d{1,4}$/.exec(key);
  return m !== null && isStarterDocKey(m[1]!);
}

/**
 * The documents written after change number `since`, oldest change first (metadata only). Without
 * `includePrivate` (a player), managers-only documents are left out in SQL - so a page is still `limit`
 * visible documents, and the change numbers simply have gaps where they were (as the contract allows).
 * (substr, not LIKE: LIKE ignores case, and the prefix is exact.)
 */
export async function changedDocs(db: SqlDatabase, spaceId: string, since: number, limit: number, includePrivate = true): Promise<DocMeta[]> {
  const { results } = includePrivate
    ? await db
        .prepare(`SELECT ${META_COLUMNS} FROM space_docs WHERE space_id = ?1 AND seq > ?2 ORDER BY seq LIMIT ?3`)
        .bind(spaceId, since, limit)
        .all<DocMetaRow>()
    : await db
        .prepare(
          `SELECT ${META_COLUMNS} FROM space_docs WHERE space_id = ?1 AND seq > ?2 AND substr(doc_key, 1, ?4) <> ?5 ORDER BY seq LIMIT ?3`,
        )
        .bind(spaceId, since, limit, PRIVATE_DOC_PREFIX.length, PRIVATE_DOC_PREFIX)
        .all<DocMetaRow>();
  return results.map(toMeta);
}

/**
 * What the online database's Clubs take, as counted against SPACES_TOTAL_BYTES: every Club's documents and games
 * (estimated as they really sit on disk), plus the imports still staged (migration 0006).
 */
export async function storageUsed(db: SqlDatabase, now: number): Promise<number> {
  return countRow(
    db,
    `SELECT (SELECT COALESCE(SUM(size_bytes + games_bytes), 0) FROM spaces)
          + (SELECT COALESCE(SUM(staged_bytes), 0) FROM imports WHERE status = 'uploading' AND expires_at > ?1) AS n`,
    now,
  );
}

/** One write in a batch: `text` is the value's JSON text, or null to delete the document. */
export interface DocOp {
  key: string;
  baseVersion: number;
  text: string | null;
  bytes: number;
}

export type WriteOutcome =
  | { kind: 'ok'; seq: number; docs: Array<{ key: string; version: number; seq: number; deleted: boolean }> }
  | { kind: 'conflict'; conflicts: DocMeta[] }
  | { kind: 'quota'; sizeBytes: number; adding: number }
  | { kind: 'docs_limit' }
  | { kind: 'storage_full' }
  /** The space was deleted, or the writer lost the right to write, while the batch was on its way. */
  | { kind: 'gone' }
  /** Other writers kept getting in first. */
  | { kind: 'busy' };

/**
 * Writes a batch of documents, all or nothing, with optimistic concurrency: each op names the version
 * it was based on (0 = "it doesn't exist"; that also matches a deleted document), and if any doesn't
 * match nothing is written and every mismatch comes back.
 *
 * How it stays exact when others write at the same time, in one transaction:
 *   1. the space's change counter moves on by the number of documents written - only if the space is
 *      live, the writer may still write, and the quota still holds; otherwise the statement sets it to
 *      NULL, which its NOT NULL constraint refuses, rolling the whole batch back;
 *   2. each document takes its change number from that counter, and its version moves on only if it
 *      is still the one read (else NULL again: a NOT NULL refusal, everything rolled back).
 * Writes to different documents never get in each other's way (D1 runs one batch at a time); after a
 * refusal it reads again and says why (a conflict, the quota, the space or the right to write gone).
 */
export async function writeDocs(
  db: SqlDatabase,
  input: {
    spaceId: string;
    actor: Actor;
    ops: DocOp[];
    now: number;
    quotaBytes: number;
    totalBytes: number;
    maxDocs?: number;
  },
): Promise<WriteOutcome> {
  const { spaceId, actor, ops, now } = input;
  const keys = ops.map((o) => o.key);
  // (🔒 a managers-only document among them, or any but the 🎱 game starters' own two - the board and the days players
  // were added (isStarterDocKey; their parts, to delete): the owner's, a manager's or a site manager's to write - checked
  // again here, so a manager made a game starter while the batch was on its way can't land the Club's stats)
  const starterMay = (k: string) => !isPrivateDocKey(k) && (isStarterDocKey(k) || isStarterDocPart(k));
  const writers: SpaceRole[] = keys.every(starterMay) ? ['owner', 'manager', 'starter'] : ['owner', 'manager'];
  for (let attempt = 0; attempt < 3; attempt++) {
    const space = await db
      .prepare('SELECT seq, size_bytes, doc_count, deleted_at FROM spaces WHERE id = ?1')
      .bind(spaceId)
      .first<{ seq: number; size_bytes: number; doc_count: number; deleted_at: number | null }>();
    if (!space || space.deleted_at !== null) return { kind: 'gone' };
    if (attempt > 0 && !actor.siteManager) {
      const role = await memberRole(db, spaceId, actor.userId);
      if (role === null || !writers.includes(role)) return { kind: 'gone' };
    }
    const current = await docMeta(db, spaceId, keys);

    const conflicts: DocMeta[] = [];
    const writes: Array<{ op: DocOp; readVersion: number }> = [];
    let sizeDelta = 0;
    let countDelta = 0;
    for (const op of ops) {
      const cur = current.get(op.key);
      const absent = !cur || cur.deleted;
      const curVersion = cur?.version ?? 0;
      if (op.baseVersion !== curVersion && !(absent && op.baseVersion === 0)) {
        conflicts.push(cur ?? { key: op.key, version: 0, seq: 0, size: 0, deleted: true, updatedAt: 0 });
        continue;
      }
      if (op.text === null && absent) continue; // deleting what isn't there: nothing to do
      sizeDelta += docSize(op.key, op.text === null ? null : op.bytes) - (cur?.size ?? 0);
      countDelta += (op.text === null ? 0 : 1) - (absent ? 0 : 1);
      writes.push({ op, readVersion: curVersion });
    }
    if (conflicts.length > 0) return { kind: 'conflict', conflicts };

    const result = (lastSeq: number) => {
      const written = new Map(writes.map((w, i) => [w.op.key, { version: w.readVersion + 1, seq: lastSeq - (writes.length - 1 - i) }]));
      return ops.map((op) => {
        const w = written.get(op.key);
        if (w) return { key: op.key, version: w.version, seq: w.seq, deleted: op.text === null };
        const cur = current.get(op.key);
        return { key: op.key, version: cur?.version ?? 0, seq: cur?.seq ?? 0, deleted: true };
      });
    };
    if (writes.length === 0) return { kind: 'ok', seq: space.seq, docs: result(space.seq) };

    if (sizeDelta > 0 && space.size_bytes + sizeDelta > input.quotaBytes) {
      return { kind: 'quota', sizeBytes: space.size_bytes, adding: sizeDelta };
    }
    if (countDelta > 0 && space.doc_count + countDelta > (input.maxDocs ?? MAX_DOCS_PER_SPACE)) return { kind: 'docs_limit' };
    if (sizeDelta > 0) {
      const total = await storageUsed(db, now);
      if (total + sizeDelta > input.totalBytes) return { kind: 'storage_full' };
    }

    const statements: SqlStatement[] = [
      db
        .prepare(
          `UPDATE spaces SET
             seq = CASE WHEN deleted_at IS NULL AND ${authority(1, 2, 3, writers)}
                         AND (?5 <= 0 OR size_bytes + ?5 <= ?8) THEN seq + ?4 ELSE NULL END,
             size_bytes = size_bytes + ?5, doc_count = doc_count + ?6, updated_at = ?7
           WHERE id = ?1 RETURNING seq`,
        )
        .bind(spaceId, actor.userId, sm(actor), writes.length, sizeDelta, countDelta, now, input.quotaBytes),
      ...writes.map((w, i) =>
        db
          .prepare(
            `INSERT INTO space_docs (space_id, doc_key, version, seq, size, deleted, updated_at, updated_by, value)
             VALUES (?1, ?2, ?3, (SELECT s.seq FROM spaces s WHERE s.id = ?1) - ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT (space_id, doc_key) DO UPDATE SET
               version = CASE WHEN space_docs.version = ?10 THEN excluded.version ELSE NULL END,
               seq = excluded.seq, size = excluded.size, deleted = excluded.deleted,
               updated_at = excluded.updated_at, updated_by = excluded.updated_by, value = excluded.value`,
          )
          .bind(
            spaceId,
            w.op.key,
            w.readVersion + 1,
            writes.length - 1 - i,
            docSize(w.op.key, w.op.text === null ? null : w.op.bytes),
            w.op.text === null ? 1 : 0,
            now,
            actor.userId,
            w.op.text,
            w.readVersion,
          ),
      ),
    ];
    let lastSeq: number | null = null;
    try {
      const results = await db.batch(statements);
      const row = (results[0] as { results?: Array<{ seq?: unknown }> } | undefined)?.results?.[0];
      lastSeq = typeof row?.seq === 'number' ? row.seq : null;
    } catch (err) {
      // Refused (NOT NULL / foreign key): a document changed since it was read, the quota filled up, or
      // the space / the right to write went away. The next round reads again and says which.
      if (err instanceof Error && /constraint failed/i.test(err.message)) continue;
      throw err;
    }
    if (lastSeq === null) throw new Error('space write returned no change number');
    return { kind: 'ok', seq: lastSeq, docs: result(lastSeq) };
  }
  return { kind: 'busy' };
}

// ---- audit -----------------------------------------------------------------------------------

export type SpaceEventType =
  | 'space_created'
  | 'space_renamed'
  | 'space_deleted'
  | 'space_restored'
  | 'space_purged'
  | 'invite_code_regenerated'
  | 'owner_transferred'
  | 'member_role_changed'
  | 'member_removed'
  | 'member_left'
  /** joined with the invite code (detail "code"), 2026-12-07 */
  | 'member_joined'
  | 'request_created'
  | 'request_approved'
  | 'request_denied'
  | 'request_cancelled'
  | 'invite_created'
  | 'invite_revoked'
  | 'invite_accepted'
  | 'invite_declined'
  | 'player_linked'
  | 'player_unlinked'
  /** "add me to one of your sessions": made (no space yet), answered (the space it went to), taken back */
  | 'invite_request_created'
  | 'invite_request_accepted'
  | 'invite_request_declined'
  | 'invite_request_cancelled'
  // Clubs part 2 (migration 0006) - a player is named by id (target_player_id), never by name or contact detail:
  /** a hand-over offered (target: who to), declined by them, taken back by the owner */
  | 'handover_offered'
  | 'handover_declined'
  | 'handover_cancelled'
  /** a player put on the roster (detail "new" | "existing" | "auto" - the same person by email and phone) */
  | 'club_player_added'
  /** renamed in the Club, taken off or put back on its roster, contact details changed (detail: "name", "inactive", "active",
   * "contact" - since 2026-12-09 "contact:<change id>", one per email or phone changed: src/player-identity.ts) */
  | 'club_player_updated'
  /** two players found to be one (target_player_id: who stays). Since 2026-12-09 one per live Club either was on, detail
   * "merge:<id>" (the journal, player_merges: names and game counts for the trail - src/merge-events.ts); before, one
   * with no Club and detail "from:<player id>" */
  | 'players_merged'
  /** ↺ a merge undone (2026-12-09): in the merge's live Clubs, detail "merge:<id>", target_player_id the player back */
  | 'players_unmerged'
  /** an account linked to its player (from the account's side), or a link taken back by a super manager */
  | 'player_account_linked'
  | 'player_account_unlinked'
  /** a game taken back (detail "game:<id>") */
  | 'game_voided'
  /** a backup staged, merged into a Club (detail "import:<id>"), discarded */
  | 'import_created'
  | 'import_merged'
  | 'import_discarded'
  /** super managers named and removed (no space; target: the account) */
  | 'super_manager_named'
  | 'super_manager_removed'
  /** 🛡 2026-12-09: a Club's ratings ⏳ / ✅ / 🚫 (detail: the mode), players sent to / back from the 🪦 Graveyard with
   * their Club (detail: how many), a deleted Club purged at once */
  | 'space_ratings_changed'
  | 'players_graveyarded'
  | 'players_restored'
  | 'space_purged_now'
  /** ↩ 2026-12-09 (migration 0011) - each "game:<id>"; the names, scores, reasons and roles stay on the game's own rows,
   * read when the trail is shown (src/game-events.ts): a game recorded live, put back by the owner, a take-back asked
   * for (a manager's or a game starter's), allowed, turned down */
  | 'game_recorded'
  | 'game_restored'
  | 'game_void_requested'
  | 'game_void_approved'
  | 'game_void_declined'
  /** ⏳ games that waited for the owner counted, or taken back (detail "games:<n>" - the late ones listed - or "import:<id>") */
  | 'held_games_counted'
  | 'held_games_taken_back'
  // 🔐 2026-12-09, a player's identity (migration 0012 - src/player-identity.ts):
  /** a player of another Club asked onto this roster, ⏳ waiting (detail in the asking Club: "auto" | "existing" |
   * "asked"; in each of the player's own Clubs: "from:<the asking Club's id>"), then accepted or declined (detail in
   * the asking Club: who answered - "player" | "owner"; in the player's own Clubs: "from:<id>") */
  | 'roster_request_created'
  | 'roster_request_accepted'
  | 'roster_request_declined'
  /** a linked player took herself off the roster of a Club she never joined ("Remove me from this roster") */
  | 'club_player_left'
  /** 🔤 2026-12-09: a player's name refused - a word mixing Latin with Cyrillic or Greek letters (detail "mixed"), or a
   * look-alike of another player's on the roster (detail "lookalike", target_player_id: that player). Never the name. */
  | 'name_lookalike_refused'
  /** 🔗 "Is this you?" - an account asked to be linked to its player (in each of the player's Clubs), a manager turned it down */
  | 'player_link_requested'
  | 'player_link_declined'
  /** 🚪 2026-12-09: "New members by code need approval" switched (detail "on" | "off") */
  | 'join_approval_changed'
  /** 🚫 2026-12-09, a super manager's brakes on an account (no space; target: the account): disabled (detail: how many of
   * its Clubs went ⏳ - each one also has its own space_ratings_changed "counted->pending"), enabled again, "No new
   * Clubs" on / off */
  | 'account_disabled'
  | 'account_enabled'
  | 'account_no_new_clubs'
  | 'account_new_clubs_allowed'
  // 🌙 2026-12-09, the end of the evening (migration 0018 - src/nights.ts, src/night-events.ts):
  /** a night closed (detail "session:<id>" - "session:<id>;auto" when the 5 a.m. boundary closed it, with no actor),
   * opened again (its reason in night_changes), its results emailed to the Club's players */
  | 'session_closed'
  | 'session_reopened'
  | 'night_emailed'
  /** 📱 the night's recipients' phones read by the owner or a manager, to text its report (detail "session:<id>" - never a
   * number; 2026-12-21, GET .../night/texts) */
  | 'night_phones_read'
  /** ✏️ a game's winner changed (detail "game:<the corrected copy's id>": the game it replaced, why - read from the games) */
  | 'game_winner_changed'
  /** 🚩 "This is wrong" on a line of a player's record (detail "change:<record_changes id>"; target_player_id: the player) */
  | 'record_disputed'
  /** 🎱 2026-12-09, virtual tables (migration 0017 - src/club-tables.ts; detail "table:<id>", its number read when the trail
   * is shown - src/table-events.ts): "Take over from Gus?" answered yes, a manager's "Close this table", a manager's "Free
   * this player" (target_player_id) */
  | 'table_taken_over'
  | 'table_closed'
  | 'table_player_freed';

export interface SpaceEvent {
  type: SpaceEventType;
  spaceId: string | null;
  actorUserId: string | null;
  viaSiteManager?: boolean;
  targetUserId?: string | null;
  /** The player it is about (Clubs part 2): an id, never a name. */
  targetPlayerId?: string | null;
  /** A short code (e.g. "player->manager", "join"). Never a secret, never text a user typed. */
  detail?: string | null;
  ip?: string | null;
}

export async function recordSpaceEvent(db: SqlDatabase, event: SpaceEvent, now: number): Promise<void> {
  await db
    .prepare(
      `INSERT INTO space_events (created_at, space_id, type, actor_user_id, via_site_manager, target_user_id, detail, ip, target_player_id)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
    )
    .bind(
      now,
      event.spaceId,
      event.type,
      event.actorUserId,
      event.viaSiteManager ? 1 : 0,
      event.targetUserId ?? null,
      event.detail ?? null,
      event.ip ?? null,
      event.targetPlayerId ?? null,
    )
    .run();
}

/** Many events in one transaction (a bulk take-back's game_voided lines - 2026-12-09), 100 rows a statement. */
export async function recordSpaceEvents(db: SqlDatabase, events: SpaceEvent[], now: number): Promise<void> {
  const statements = [];
  for (let i = 0; i < events.length; i += 100) {
    const rows = events.slice(i, i + 100).map((e) => ({
      s: e.spaceId,
      t: e.type,
      a: e.actorUserId,
      v: e.viaSiteManager ? 1 : 0,
      u: e.targetUserId ?? null,
      d: e.detail ?? null,
      i: e.ip ?? null,
      p: e.targetPlayerId ?? null,
    }));
    statements.push(
      db
        .prepare(
          `INSERT INTO space_events (created_at, space_id, type, actor_user_id, via_site_manager, target_user_id, detail, ip, target_player_id)
           SELECT ?1, json_extract(j.value, '$.s'), json_extract(j.value, '$.t'), json_extract(j.value, '$.a'), json_extract(j.value, '$.v'),
             json_extract(j.value, '$.u'), json_extract(j.value, '$.d'), json_extract(j.value, '$.i'), json_extract(j.value, '$.p')
           FROM json_each(?2) AS j ORDER BY j.key`,
        )
        .bind(now, JSON.stringify(rows)),
    );
  }
  if (statements.length) await db.batch(statements);
}

export interface SpaceEventView {
  id: number;
  created_at: number;
  space_id: string | null;
  type: string;
  actor_user_id: string | null;
  actor_email: string | null;
  actor_name: string | null;
  via_site_manager: number;
  target_user_id: string | null;
  target_email: string | null;
  target_name: string | null;
  target_player_id: string | null;
  detail: string | null;
}

const EVENT_SELECT = `SELECT e.id, e.created_at, e.space_id, e.type, e.actor_user_id, au.email AS actor_email, au.name AS actor_name,
    e.via_site_manager, e.target_user_id, tu.email AS target_email, tu.name AS target_name, e.target_player_id, e.detail
  FROM space_events e LEFT JOIN users au ON au.id = e.actor_user_id LEFT JOIN users tu ON tu.id = e.target_user_id`;

/**
 * A space's trail (or, with spaceId null, every space's), newest first, before event id `before` - only the kinds,
 * the actor and the target player `filter` names (src/activity.ts: /manage's and /admin's filters, finding A7).
 */
export async function listSpaceEvents(
  db: SqlDatabase,
  spaceId: string | null,
  before: number,
  limit: number,
  filter: EventFilter = NO_FILTER,
): Promise<SpaceEventView[]> {
  // (two statements, so a Club's trail reads its own index)
  const statement =
    spaceId === null
      ? ((w) => db.prepare(`${EVENT_SELECT} WHERE e.id < ?1${w.sql} ORDER BY e.id DESC LIMIT ?2`).bind(before, limit, ...w.values))(filterSql(filter, 3))
      : ((w) => db.prepare(`${EVENT_SELECT} WHERE e.space_id = ?1 AND e.id < ?2${w.sql} ORDER BY e.id DESC LIMIT ?3`).bind(spaceId, before, limit, ...w.values))(filterSql(filter, 4));
  return (await statement.all<SpaceEventView>()).results;
}

// ---- site managers' lists --------------------------------------------------------------------

export interface AdminSpaceRow {
  id: string;
  name: string;
  ratings_mode: 'counted' | 'pending' | 'excluded';
  deleted_reason: string | null;
  graveyard_count: number;
  seq: number;
  size_bytes: number;
  doc_count: number;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
  owner_user_id: string | null;
  owner_email: string | null;
  owner_name: string | null;
  member_count: number;
  manager_count: number;
  serial: number | null;
  game_count: number;
}

const ADMIN_SPACE_SELECT = `SELECT s.id, s.name, s.serial, s.game_count, s.seq, s.size_bytes, s.doc_count, s.created_at, s.updated_at, s.deleted_at,
    s.ratings_mode, s.deleted_reason, (SELECT COUNT(*) FROM player_graveyard pg WHERE pg.space_id = s.id) AS graveyard_count,
    o.user_id AS owner_user_id, ou.email AS owner_email, ou.name AS owner_name,
    (SELECT COUNT(*) FROM space_members c WHERE c.space_id = s.id) AS member_count,
    (SELECT COUNT(*) FROM space_members c WHERE c.space_id = s.id AND c.role = 'manager') AS manager_count
  FROM spaces s
  LEFT JOIN space_members o ON o.space_id = s.id AND o.role = 'owner'
  LEFT JOIN users ou ON ou.id = o.user_id`;

/**
 * Every space, newest first, keyset-paged by (created_at, id). `q` matches the name, the owner's email (instr, not
 * LIKE: no wildcards to escape, and D1 caps LIKE patterns at 50 bytes), or the serial number (`serial`: C-000123,
 * c123 or 123 as typed).
 */
export async function adminListSpaces(
  db: SqlDatabase,
  input: { q: string; serial: number | null; deleted: 'any' | 'only' | 'none'; after: [number, string] | null; limit: number },
): Promise<AdminSpaceRow[]> {
  const [afterAt, afterId] = input.after ?? [Number.MAX_SAFE_INTEGER, ''];
  const { results } = await db
    .prepare(
      `${ADMIN_SPACE_SELECT}
       WHERE (?1 = '' OR instr(lower(s.name), lower(?1)) > 0 OR instr(lower(COALESCE(ou.email, '')), lower(?1)) > 0 OR s.serial = ?6)
         AND (?2 = 'any' OR (?2 = 'only' AND s.deleted_at IS NOT NULL) OR (?2 = 'none' AND s.deleted_at IS NULL))
         AND (s.created_at < ?3 OR (s.created_at = ?3 AND (?4 = '' OR s.id < ?4)))
       ORDER BY s.created_at DESC, s.id DESC LIMIT ?5`,
    )
    .bind(input.q, input.deleted, afterAt, afterId, input.limit, input.serial)
    .all<AdminSpaceRow>();
  return results;
}

export async function adminFindSpace(db: SqlDatabase, spaceId: string): Promise<AdminSpaceRow | null> {
  return db.prepare(`${ADMIN_SPACE_SELECT} WHERE s.id = ?1`).bind(spaceId).first<AdminSpaceRow>();
}

export interface AdminRequestRow {
  id: string;
  space_id: string;
  space_name: string;
  user_id: string;
  email: string;
  name: string | null;
  created_at: number;
  current_role: SpaceRole | null;
}

/** Every pending manager request (live spaces), oldest first, keyset-paged by (created_at, id). */
export async function adminPendingManagerRequests(
  db: SqlDatabase,
  after: [number, string] | null,
  limit: number,
): Promise<AdminRequestRow[]> {
  const [afterAt, afterId] = after ?? [-1, ''];
  const { results } = await db
    .prepare(
      `SELECT r.id, r.space_id, s.name AS space_name, r.user_id, u.email, u.name, r.created_at,
         (SELECT m.role FROM space_members m WHERE m.space_id = r.space_id AND m.user_id = r.user_id) AS current_role
       FROM space_requests r JOIN spaces s ON s.id = r.space_id JOIN users u ON u.id = r.user_id
       WHERE r.kind = 'manager' AND r.status = 'pending' AND s.deleted_at IS NULL
         AND (r.created_at > ?1 OR (r.created_at = ?1 AND r.id > ?2))
       ORDER BY r.created_at, r.id LIMIT ?3`,
    )
    .bind(afterAt, afterId, limit)
    .all<AdminRequestRow>();
  return results;
}

export interface AdminManagerRow {
  space_id: string;
  space_name: string;
  user_id: string;
  email: string;
  name: string | null;
  role: SpaceRole;
  created_at: number;
}

/** Every owner and manager of a live space, by email then space, keyset-paged. */
export async function adminListManagers(
  db: SqlDatabase,
  input: { q: string; after: [string, string] | null; limit: number },
): Promise<AdminManagerRow[]> {
  const [afterEmail, afterSpace] = input.after ?? ['', ''];
  const { results } = await db
    .prepare(
      `SELECT m.space_id, s.name AS space_name, m.user_id, u.email, u.name, m.role, m.created_at
       FROM space_members m JOIN spaces s ON s.id = m.space_id JOIN users u ON u.id = m.user_id
       WHERE m.role IN ('owner', 'manager') AND s.deleted_at IS NULL
         AND (?1 = '' OR instr(lower(u.email), lower(?1)) > 0 OR instr(lower(s.name), lower(?1)) > 0)
         AND (lower(u.email) > ?2 OR (lower(u.email) = ?2 AND m.space_id > ?3))
       ORDER BY lower(u.email), m.space_id LIMIT ?4`,
    )
    .bind(input.q, afterEmail, afterSpace, input.limit)
    .all<AdminManagerRow>();
  return results;
}

export interface AdminAccountRow {
  id: string;
  email: string;
  name: string | null;
  email_verified_at: number | null;
  disabled_at: number | null;
  password_reset_at: number | null;
  created_at: number;
  owned: number;
  memberships: number;
  /** The account's super_managers row (migration 0006), if any. */
  super_source: 'env' | 'named' | null;
  /** 🚫 "No new Clubs" (migration 0014) */
  no_new_clubs_at: number | null;
  /** the live Clubs it owns whose games ✅ count - what "🚫 Disable account" sets ⏳ */
  owned_counted: number;
}

/** Accounts whose email contains `q`, by email, keyset-paged. Never a hash or a token. */
export async function adminFindAccounts(
  db: SqlDatabase,
  input: { q: string; after: string | null; limit: number },
): Promise<AdminAccountRow[]> {
  const { results } = await db
    .prepare(
      `SELECT u.id, u.email, u.name, u.email_verified_at, u.disabled_at, u.password_reset_at, u.created_at,
         (SELECT COUNT(*) FROM space_members m WHERE m.user_id = u.id AND m.role = 'owner') AS owned,
         (SELECT COUNT(*) FROM space_members m WHERE m.user_id = u.id) AS memberships,
         (SELECT sm.source FROM super_managers sm WHERE sm.user_id = u.id) AS super_source, u.no_new_clubs_at,
         (SELECT COUNT(*) FROM space_members m JOIN spaces os ON os.id = m.space_id
          WHERE m.user_id = u.id AND m.role = 'owner' AND os.deleted_at IS NULL AND os.ratings_mode = 'counted') AS owned_counted
       FROM users u
       WHERE (?1 = '' OR instr(lower(u.email), lower(?1)) > 0) AND lower(u.email) > ?2
       ORDER BY lower(u.email) LIMIT ?3`,
    )
    .bind(input.q, input.after ?? '', input.limit)
    .all<AdminAccountRow>();
  return results;
}

export interface AdminUserSpaceRow {
  space_id: string;
  space_name: string;
  role: SpaceRole;
  deleted_at: number | null;
}

export async function adminUserSpaces(db: SqlDatabase, userId: string): Promise<AdminUserSpaceRow[]> {
  const { results } = await db
    .prepare(
      `SELECT m.space_id, s.name AS space_name, m.role, s.deleted_at
       FROM space_members m JOIN spaces s ON s.id = m.space_id WHERE m.user_id = ?1
       ORDER BY s.created_at, s.id LIMIT ?2`,
    )
    .bind(userId, MAX_MEMBERSHIPS_PER_USER + 50)
    .all<AdminUserSpaceRow>();
  return results;
}

export interface AdminRosterOnlyRow {
  space_id: string;
  space_name: string;
  serial: number | null;
  player_name: string;
  active: number;
  deleted_at: number | null;
}

/**
 * The Clubs where the account's linked player is on the roster but the account isn't a member (2026-12-09, the
 * signed-in night test: /admin › Accounts › Their Clubs "shows only memberships") - "plays in, not a member".
 */
export async function adminUserRosterOnly(db: SqlDatabase, userId: string): Promise<AdminRosterOnlyRow[]> {
  const { results } = await db
    .prepare(
      `SELECT cp.space_id, s.name AS space_name, s.serial, cp.name AS player_name, cp.active, s.deleted_at
       FROM players p JOIN club_players cp ON cp.player_id = p.id AND cp.pending_since IS NULL AND cp.left_at IS NULL
       JOIN spaces s ON s.id = cp.space_id
       WHERE p.user_id = ?1 AND p.merged_into IS NULL
         AND NOT EXISTS (SELECT 1 FROM space_members m WHERE m.space_id = cp.space_id AND m.user_id = ?1)
       ORDER BY s.created_at, s.id LIMIT 300`,
    )
    .bind(userId)
    .all<AdminRosterOnlyRow>();
  return results;
}

// ---- 🚫 a super manager's brakes on an account (2026-12-09, the signed-in night test: accounts couldn't be disabled) ----
// The routes (src/spaces.ts, /admin/accounts/:id/...) check who may; the sessions go with store.ts deleteUserSessions.

/** 🚫 Disabled (`at`) or enabled again (null). False when there's no such account or nothing changed. */
export async function setAccountDisabled(db: SqlDatabase, userId: string, at: number | null, now: number): Promise<boolean> {
  const r = await db
    .prepare(
      at === null
        ? 'UPDATE users SET disabled_at = NULL, updated_at = ?2 WHERE id = ?1 AND disabled_at IS NOT NULL'
        : 'UPDATE users SET disabled_at = ?2, updated_at = ?2 WHERE id = ?1 AND disabled_at IS NULL',
    )
    .bind(userId, at ?? now)
    .run();
  return r.meta.changes === 1;
}

/** 🚫 "No new Clubs" on (`at`) or off (null). False when there's no such account or nothing changed. */
export async function setNoNewClubs(db: SqlDatabase, userId: string, at: number | null, now: number): Promise<boolean> {
  const r = await db
    .prepare(
      at === null
        ? 'UPDATE users SET no_new_clubs_at = NULL, updated_at = ?2 WHERE id = ?1 AND no_new_clubs_at IS NOT NULL'
        : 'UPDATE users SET no_new_clubs_at = ?2, updated_at = ?2 WHERE id = ?1 AND no_new_clubs_at IS NULL',
    )
    .bind(userId, at ?? now)
    .run();
  return r.meta.changes === 1;
}

/** The live Clubs this account owns whose games ✅ count (a disabled account's go ⏳ - 🚫 left-out ones stay as they are). */
export async function ownedCountedClubs(db: SqlDatabase, userId: string): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT s.id FROM space_members m JOIN spaces s ON s.id = m.space_id
       WHERE m.user_id = ?1 AND m.role = 'owner' AND s.deleted_at IS NULL AND s.ratings_mode = 'counted' ORDER BY s.created_at, s.id LIMIT ?2`,
    )
    .bind(userId, MAX_MEMBERSHIPS_PER_USER + 50)
    .all<{ id: string }>();
  return results.map((r) => r.id);
}

// ---- housekeeping ----------------------------------------------------------------------------

const PURGE_SPACES_PER_RUN = 10;
const PURGE_CHUNK = 100; // document rows per DELETE (they can be 1.5 MB each)
const PURGE_CHUNKS_PER_RUN = 300;
export const DECIDED_REQUEST_TTL_MS = 90 * DAY;
export const SPACE_EVENT_RETENTION_MS = 365 * DAY;

/**
 * Daily clean-up for spaces (after cleanup() in store.ts):
 *   * purges spaces deleted more than 30 days ago - their documents in chunks, then the row (members,
 *     requests, invitations and links go with it); a few per run, the rest on the next;
 *   * forgets deletions (tombstones) older than 30 days, moving purged_seq up so devices that last
 *     synced before them read everything again; counts every space's size and documents again;
 *   * deletes decided requests / invitations / invitation requests and expired ones after a while,
 *     year-old events, and merge journals past their 30 days (2026-12-09).
 */
export async function cleanupSpaces(db: SqlDatabase, now: number): Promise<void> {
  const { results: due } = await db
    .prepare('SELECT id FROM spaces WHERE deleted_at IS NOT NULL AND deleted_at <= ?1 ORDER BY deleted_at LIMIT ?2')
    .bind(now - PURGE_AFTER_MS, PURGE_SPACES_PER_RUN)
    .all<{ id: string }>();
  let chunks = 0;
  for (const { id } of due) {
    let done = false;
    // (its games first, a chunk at a time with their players: they stopped counting when the Club was deleted)
    while (chunks < PURGE_CHUNKS_PER_RUN) {
      chunks += 1;
      const r = await db
        .prepare('DELETE FROM games WHERE id IN (SELECT id FROM games WHERE space_id = ?1 LIMIT ?2)')
        .bind(id, PURGE_CHUNK * 5)
        .run();
      if (r.meta.changes === 0) {
        done = true;
        break;
      }
    }
    if (!done) break;
    done = false;
    while (chunks < PURGE_CHUNKS_PER_RUN) {
      chunks += 1;
      const r = await db
        .prepare(
          'DELETE FROM space_docs WHERE space_id = ?1 AND doc_key IN (SELECT doc_key FROM space_docs WHERE space_id = ?1 LIMIT ?2)',
        )
        .bind(id, PURGE_CHUNK)
        .run();
      if (r.meta.changes === 0) {
        done = true;
        break;
      }
    }
    if (!done) break; // more next time
    const gone = await db
      .prepare('DELETE FROM spaces WHERE id = ?1 AND deleted_at IS NOT NULL AND deleted_at <= ?2')
      .bind(id, now - PURGE_AFTER_MS)
      .run();
    // (at least 1: D1 counts every row the foreign keys delete or clear with the space)
    if (gone.meta.changes >= 1) await recordSpaceEvent(db, { type: 'space_purged', spaceId: id, actorUserId: null }, now);
  }

  const tombstoneCutoff = now - TOMBSTONE_TTL_MS;
  await db.batch([
    db
      .prepare(
        `UPDATE spaces SET
           purged_seq = max(purged_seq, (SELECT MAX(d.seq) FROM space_docs d WHERE d.space_id = spaces.id AND d.deleted = 1 AND d.updated_at <= ?1))
         WHERE id IN (SELECT d.space_id FROM space_docs d WHERE d.deleted = 1 AND d.updated_at <= ?1)`,
      )
      .bind(tombstoneCutoff),
    db.prepare('DELETE FROM space_docs WHERE deleted = 1 AND updated_at <= ?1').bind(tombstoneCutoff),
    // Counted again from the rows (writes keep these exact; this also mends anything that drifted).
    db.prepare(
      `UPDATE spaces SET
         size_bytes = (SELECT COALESCE(SUM(d.size), 0) FROM space_docs d WHERE d.space_id = spaces.id),
         doc_count = (SELECT COUNT(*) FROM space_docs d WHERE d.space_id = spaces.id AND d.deleted = 0),
         game_count = (SELECT COUNT(*) FROM games g WHERE g.space_id = spaces.id AND g.voided_at IS NULL),
         games_bytes = (SELECT COALESCE(SUM(g.size), 0) FROM games g WHERE g.space_id = spaces.id)`,
    ),
    // hand-overs past their 14 days; staged imports past theirs (and finished imports' summaries after 30)
    db.prepare('DELETE FROM space_handovers WHERE expires_at <= ?1').bind(now),
    ...importCleanupStatements(db, now),
    // (a merge's journal after its 30 days: it can't be undone any more - its aliases stay with the Club)
    ...mergeJournalCleanupStatements(db, now),
    db
      .prepare("DELETE FROM space_requests WHERE (status <> 'pending' AND decided_at <= ?1) OR created_at <= ?1")
      .bind(now - DECIDED_REQUEST_TTL_MS),
    db
      .prepare("DELETE FROM space_invites WHERE (status <> 'pending' AND decided_at <= ?1) OR expires_at <= ?1")
      .bind(now - PURGE_AFTER_MS),
    // (their per-address counts stay: "at most 3, ever")
    db
      .prepare("DELETE FROM space_invite_requests WHERE (status <> 'pending' AND decided_at <= ?1) OR expires_at <= ?1")
      .bind(now - PURGE_AFTER_MS),
    db.prepare('DELETE FROM space_events WHERE created_at <= ?1').bind(now - SPACE_EVENT_RETENTION_MS),
    // (renames as long as the trail that names them - src/activity.ts)
    purgeRenamesStatement(db, now, SPACE_EVENT_RETENTION_MS),
  ]);
  // (🪦 Graveyard players their Club's purge left with nothing: removed for good)
  await purgeGraveyardOrphans(db);
}
