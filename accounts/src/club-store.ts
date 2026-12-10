// All SQL for Clubs part 2 (docs/clubs-design.md; contract docs/clubs-api.md): players - one person across every
// Club -, a Club's roster, its sessions, its finished games, the Leaderboard, a player's history and head-to-head,
// merging two players, and linking a player to the account that is them. Ratings: src/club-ratings.ts.
//
// Rules (as in space-store.ts):
//   * every function that touches one Club's rows takes the Club (space) id and filters on it; the routes
//     (src/clubs.ts) call them only after checking the signed-in user's role in that Club in this database;
//   * a write that depends on a role checks it again in its own SQL (authority()), so a removal or demotion
//     landing between the route's check and the write can't be stepped around;
//   * a player's contact details (email_norm, phone_norm) leave this file only for super managers and the managers
//     of the player's Clubs (the routes decide; never for players, never into an audit row or an email).
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { newId } from './crypto.ts';
import type { SqlDatabase, SqlStatement } from './db.ts';
import { bumpRatingsEpoch, refreshPlayerRatings } from './club-ratings.ts';
import { clientDevice, sameRackElsewhere, sameRackSql } from './club-tables.ts';
import { msToTs, nameKey } from './club-validate.ts';
import { fillNameSkeletons, skeleton } from './name-lookalikes.ts';
import { DEFAULT_RATING, PROVISIONAL_GAMES } from './rating.ts';
import type { Actor, SpaceRole } from './space-store.ts';

export const MAX_GAMES_PER_CLUB = 100_000;
export const MAX_ROSTER_PER_CLUB = 2_000;
export const MAX_SESSIONS_LISTED = 100;
/**
 * What a game is estimated to take on disk, against SPACES_TOTAL_BYTES (D1's 10 GB holds everything) and the Club's
 * own allowance for games: the games row with its six indexes (random UUIDs and a 64-character dedup key: B-trees
 * about two-thirds full), plus per player the game_players row with its three. Measured in SQLite (the format D1
 * uses), 1,500 games each: about 1,070 bytes for a one-on-one game, 1,680 for two against two - ~470 + ~300 per
 * player. Counted: 640 + 320 per player (1,280 / 1,920), plus the UTF-8 bytes of the text each game carries - its
 * label, details, client id, race id and game type twice (a row of a few KB fills its page badly), the client id
 * once more (its index), each player's name one and a half times. (Security review 2026-12-07: the names weren't
 * counted and the rest by UTF-16 units - 16 against 16 with long emoji names took 2.1 times what was counted, a game
 * with 2 KB of details 1.5 times: the 8 GiB cap no longer kept D1 under 10 GB.)
 * test/clubs.test.ts "storage" checks the count stays above what the pages grow by. (2026-12-09, migration 0011: 800,
 * up 160 - the who-recorded-it index, a ⏳ held game's index entry, and the game_recorded row each game now leaves in its
 * Club's Activity: 400 one-on-one games, most of them held past 60 an hour, grew the pages ~1,410 bytes each.)
 */
export const GAME_ROW_BYTES = 800;
export const GAME_PLAYER_ROW_BYTES = 320;

export function formatSerial(serial: number | null): string | null {
  return serial === null ? null : `C-${String(serial).padStart(6, '0')}`;
}

/** "C-000123", "c123", "000123" -> 123 (a search box); null when it isn't one. */
export function parseSerial(q: string): number | null {
  const m = /^(?:C-?)?0*(\d{1,9})$/i.exec(q.trim());
  return m ? Number(m[1]) : null;
}

function changes(result: unknown): number {
  const meta = (result as { meta?: { changes?: unknown } } | null | undefined)?.meta;
  return typeof meta?.changes === 'number' ? meta.changes : 0;
}

export function sm(actor: Actor): number {
  return actor.siteManager ? 1 : 0;
}

/**
 * As space-store.ts authority(): SQL true when ?<me> holds one of `roles` in the Club ?<space>, or ?<superManager>
 * is 1. The roles are the code's own constants, never request input.
 */
export function authority(space: number, me: number, superManager: number, roles: readonly SpaceRole[]): string {
  for (const r of roles) if (r !== 'owner' && r !== 'manager' && r !== 'starter' && r !== 'player') throw new Error('unknown role');
  const list = roles.map((r) => `'${r}'`).join(', ');
  return `(?${superManager} = 1 OR EXISTS (SELECT 1 FROM space_members au WHERE au.space_id = ?${space} AND au.user_id = ?${me} AND au.role IN (${list})))`;
}

export function live(space: number): string {
  return `EXISTS (SELECT 1 FROM spaces lv WHERE lv.id = ?${space} AND lv.deleted_at IS NULL)`;
}

/**
 * SQL true when the roster place `cp` makes that Club one of the player's Clubs: not ⏳ waiting for the player's (or
 * their other Club's owner's) approval, nor declined, nor one the player took herself off (2026-12-09, the signed-in
 * night test: a manager pulled players from other Clubs into his own - migration 0012). Who may see a player, change
 * them or list their Clubs goes by these places only: a place nobody accepted gives nothing, and can't "freeze" a
 * player by making their real Clubs' managers no longer manage all of them.
 */
export function heldPlace(cp: string): string {
  return `(${cp}.pending_since IS NULL AND ${cp}.left_at IS NULL)`;
}

export class NameTakenError extends Error {}

function isUnique(err: unknown): boolean {
  return err instanceof Error && /UNIQUE constraint failed/i.test(err.message);
}

// ---- players ---------------------------------------------------------------------------------

export interface PlayerRow {
  id: string;
  display_name: string;
  name_key: string;
  user_id: string | null;
  email_norm: string | null;
  phone_norm: string | null;
  created_by: string | null;
  created_at: number;
  updated_at: number;
  merged_into: string | null;
}

const PLAYER_COLUMNS = 'p.id, p.display_name, p.name_key, p.user_id, p.email_norm, p.phone_norm, p.created_by, p.created_at, p.updated_at, p.merged_into';

export async function findPlayer(db: SqlDatabase, id: string): Promise<PlayerRow | null> {
  return db.prepare(`SELECT ${PLAYER_COLUMNS} FROM players p WHERE p.id = ?1`).bind(id).first<PlayerRow>();
}

/** The player an id means now: a merged player's id leads to whoever they were merged into. */
export async function currentPlayer(db: SqlDatabase, id: string): Promise<PlayerRow | null> {
  let row = await findPlayer(db, id);
  for (let hops = 0; row && row.merged_into && hops < 20; hops++) row = await findPlayer(db, row.merged_into);
  return row && row.merged_into === null ? row : null;
}

/**
 * The one player these contact details are, automatically (decision 1, as the brief has it: the email AND the
 * phone both match, nothing contradicting): a player - anywhere - whose known addresses (the one a manager entered,
 * the linked account's confirmed one) are all this email and whose known phones are all this phone, with at least
 * one of each. The oldest such player when there are several (they're the same person; a merge tidies them up).
 */
export async function fullContactMatch(db: SqlDatabase, email: string, phone: string): Promise<string | null> {
  const { results: byEmail } = await db
    .prepare(
      `SELECT p.id AS id, p.email_norm AS email_norm, p.phone_norm AS phone_norm, p.created_at AS created_at, u.email AS account_email, u.phone AS account_phone
       FROM players p LEFT JOIN users u ON u.id = p.user_id AND u.email_verified_at IS NOT NULL
       WHERE p.merged_into IS NULL AND p.email_norm = ?1 AND NOT EXISTS (SELECT 1 FROM player_graveyard pg WHERE pg.player_id = p.id)
       UNION
       SELECT p.id AS id, p.email_norm AS email_norm, p.phone_norm AS phone_norm, p.created_at AS created_at, u.email AS account_email, u.phone AS account_phone
       FROM users u JOIN players p ON p.user_id = u.id
       WHERE u.email = ?1 AND u.email_verified_at IS NOT NULL AND p.merged_into IS NULL AND NOT EXISTS (SELECT 1 FROM player_graveyard pg WHERE pg.player_id = p.id)
       ORDER BY created_at, id LIMIT 50`,
    )
    .bind(email)
    .all<{ id: string; email_norm: string | null; phone_norm: string | null; account_email: string | null; account_phone: string | null }>();
  for (const r of byEmail) {
    const emails = [r.email_norm, r.account_email].filter((x): x is string => x !== null).map((x) => x.toLowerCase());
    const phones = [r.phone_norm, r.account_phone].filter((x): x is string => x !== null);
    if (emails.length && phones.length && emails.every((e) => e === email) && phones.every((p) => p === phone)) return r.id;
  }
  return null;
}

export interface CandidateRow {
  id: string;
  display_name: string;
  email_norm: string | null;
  phone_norm: string | null;
  user_id: string | null;
  by_email: number;
  by_phone: number;
  by_name: number;
}

/**
 * Who this might be, among the players the manager may see (decision 1): the players on the rosters of the live
 * Clubs they own or manage - or, for a super manager, every player. A match on the email, the phone (as a manager
 * entered them) or the name (folded, in those Clubs). Never a player outside that set: asking can't tell anyone
 * whether an address or a number is known elsewhere.
 */
export async function candidates(
  db: SqlDatabase,
  input: { actor: Actor; name: string | null; email: string | null; phone: string | null; limit?: number },
): Promise<CandidateRow[]> {
  const key = input.name ? nameKey(input.name) : null;
  const visible = input.actor.siteManager
    ? `SELECT p.id FROM players p WHERE p.merged_into IS NULL`
    : `SELECT cp.player_id AS id FROM club_players cp
         JOIN space_members m ON m.space_id = cp.space_id AND m.user_id = ?1 AND m.role IN ('owner', 'manager')
         JOIN spaces s ON s.id = cp.space_id AND s.deleted_at IS NULL
         WHERE ${heldPlace('cp')}`;
  const nameMatch = input.actor.siteManager
    ? `(?4 IS NOT NULL AND (p.name_key = ?4 OR EXISTS (SELECT 1 FROM club_players n WHERE n.player_id = p.id AND n.name_key = ?4)))`
    : `(?4 IS NOT NULL AND EXISTS (SELECT 1 FROM club_players n
          JOIN space_members nm ON nm.space_id = n.space_id AND nm.user_id = ?1 AND nm.role IN ('owner', 'manager')
          JOIN spaces ns ON ns.id = n.space_id AND ns.deleted_at IS NULL
          WHERE n.player_id = p.id AND n.name_key = ?4 AND ${heldPlace('n')}))`;
  const { results } = await db
    .prepare(
      `SELECT p.id, p.display_name, p.email_norm, p.phone_norm, p.user_id,
         (?2 IS NOT NULL AND p.email_norm = ?2) AS by_email,
         (?3 IS NOT NULL AND p.phone_norm = ?3) AS by_phone,
         ${nameMatch} AS by_name
       FROM players p
       WHERE p.merged_into IS NULL AND p.id IN (${visible})
         AND ((?2 IS NOT NULL AND p.email_norm = ?2) OR (?3 IS NOT NULL AND p.phone_norm = ?3) OR ${nameMatch})
       ORDER BY (?2 IS NOT NULL AND p.email_norm = ?2) + (?3 IS NOT NULL AND p.phone_norm = ?3) DESC, p.created_at, p.id
       LIMIT ?5`,
    )
    .bind(input.actor.userId, input.email, input.phone, key, input.limit ?? 20)
    .all<CandidateRow>();
  return results;
}

/**
 * True when the player is on the roster of a live Club this user owns or manages (or the user is a super manager) - a
 * place there they hold (heldPlace): one waiting for approval shows nothing of them, contact details included.
 */
export async function canSeePlayer(db: SqlDatabase, actor: Actor, playerId: string): Promise<boolean> {
  if (actor.siteManager) return true;
  const row = await db
    .prepare(
      `SELECT 1 AS ok FROM club_players cp
       JOIN space_members m ON m.space_id = cp.space_id AND m.user_id = ?2 AND m.role IN ('owner', 'manager')
       JOIN spaces s ON s.id = cp.space_id AND s.deleted_at IS NULL
       WHERE cp.player_id = ?1 AND ${heldPlace('cp')} AND NOT EXISTS (SELECT 1 FROM player_graveyard pg WHERE pg.player_id = cp.player_id) LIMIT 1`,
    )
    .bind(playerId, actor.userId)
    .first<{ ok: number }>();
  return row !== null;
}

/**
 * True when this user owns or manages EVERY Club the player is on the roster of (active or not) - a deleted one
 * waiting for its purge included, since it can be restored -, and at least one of them is live: what changing a
 * shared player (their contact details, a merge) needs short of a super manager. (Security review 2026-12-07: with
 * the deleted Clubs left out, a manager of the player's only other Club could repoint their address at their own
 * while that Club waited for its purge - and, signing in, become "the player", who sees every Club once it's back.)
 * Places they don't hold are left out (heldPlace, 2026-12-09): a Club that asked for them and waits - or was turned
 * down - is none of theirs, so it neither grants anything nor stops their own Clubs' managers.
 */
export async function managesAllClubsOf(db: SqlDatabase, userId: string, playerId: string): Promise<boolean> {
  return holdsAllClubsOf(db, userId, playerId, "'owner', 'manager'");
}

/**
 * The same, as the OWNER of every one of those Clubs (2026-12-09, the signed-in night test: a manager merged the
 * owner's player into his own) - what a merge, an un-merge and a shared player's contact details need short of a
 * super manager.
 */
export async function ownsAllClubsOf(db: SqlDatabase, userId: string, playerId: string): Promise<boolean> {
  return holdsAllClubsOf(db, userId, playerId, "'owner'");
}

async function holdsAllClubsOf(db: SqlDatabase, userId: string, playerId: string, roles: "'owner', 'manager'" | "'owner'"): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS clubs,
         SUM(EXISTS (SELECT 1 FROM space_members m WHERE m.space_id = cp.space_id AND m.user_id = ?2 AND m.role IN (${roles}))) AS managed,
         SUM(s.deleted_at IS NULL) AS live
       FROM club_players cp JOIN spaces s ON s.id = cp.space_id
       WHERE cp.player_id = ?1 AND ${heldPlace('cp')}`,
    )
    .bind(playerId, userId)
    .first<{ clubs: number; managed: number | null; live: number | null }>();
  return !!row && (row.live ?? 0) > 0 && row.managed === row.clubs;
}

export interface PlayerClubRow {
  space_id: string;
  space_name: string;
  serial: number | null;
  name: string;
  active: number;
}

/**
 * The live Clubs a player is on the roster of (active or not), oldest first - only those of `only` when given. Places
 * they hold only (heldPlace): a Club still waiting for their Accept isn't one they "play in" (2026-12-09).
 */
export async function clubsOfPlayer(db: SqlDatabase, playerId: string, only: string[] | null = null): Promise<PlayerClubRow[]> {
  const { results } = await db
    .prepare(
      `SELECT cp.space_id, s.name AS space_name, s.serial, cp.name, cp.active FROM club_players cp
       JOIN spaces s ON s.id = cp.space_id AND s.deleted_at IS NULL
       WHERE cp.player_id = ?1 AND ${heldPlace('cp')} AND (?2 IS NULL OR cp.space_id IN (SELECT j.value FROM json_each(?2) AS j))
       ORDER BY cp.added_at, cp.space_id LIMIT 300`,
    )
    .bind(playerId, only === null ? null : JSON.stringify(only))
    .all<PlayerClubRow>();
  return results;
}

export async function ratingOf(db: SqlDatabase, playerId: string): Promise<{ rating: number; games: number }> {
  const row = await db.prepare('SELECT rating, games FROM player_ratings WHERE player_id = ?1').bind(playerId).first<{ rating: number; games: number }>();
  return row ?? { rating: DEFAULT_RATING, games: 0 };
}

// ---- the roster ------------------------------------------------------------------------------

export interface RosterRow {
  player_id: string;
  name: string;
  active: number;
  added_at: number;
  display_name: string;
  user_id: string | null;
  email_norm: string | null;
  phone_norm: string | null;
  rating: number | null;
  rating_games: number | null;
  account_member: number;
  /** ⏳ waiting for approval since (migration 0012); left_at: she took herself off this roster */
  pending_since: number | null;
  left_at: number | null;
  /** the role here of the account linked to this player, when it's a member (/manage's one Players list - 2026-12-09) */
  member_role: SpaceRole | null;
  member_user_id: string | null;
}

// (declined places are off the roster for good - kept only so the games recorded while they waited never count)
const ROSTER_SELECT = `SELECT cp.player_id, cp.name, cp.active, cp.added_at, p.display_name, p.user_id, p.email_norm, p.phone_norm,
    r.rating, r.games AS rating_games,
    (p.user_id IS NOT NULL AND EXISTS (SELECT 1 FROM space_members am WHERE am.space_id = cp.space_id AND am.user_id = p.user_id)) AS account_member,
    cp.pending_since, cp.left_at, mr.role AS member_role, mr.user_id AS member_user_id
  FROM club_players cp JOIN players p ON p.id = cp.player_id LEFT JOIN player_ratings r ON r.player_id = cp.player_id
  LEFT JOIN space_members mr ON mr.space_id = cp.space_id AND mr.user_id = p.user_id`;

export async function roster(db: SqlDatabase, spaceId: string, includeInactive: boolean): Promise<RosterRow[]> {
  const { results } = await db
    .prepare(`${ROSTER_SELECT} WHERE cp.space_id = ?1 AND cp.declined_at IS NULL ${includeInactive ? '' : 'AND cp.active = 1'} ORDER BY cp.name_key, cp.player_id LIMIT ?2`)
    .bind(spaceId, MAX_ROSTER_PER_CLUB + 50)
    .all<RosterRow>();
  return results;
}

/** Several Clubs' rosters at once (🏛 Every Club): each player once - their name on the first roster they joined (two
 * at the same moment: the one written first - rowid), active if they are on any of them. */
export async function rosterNamesIn(db: SqlDatabase, spaceIds: string[]): Promise<Map<string, { name: string; active: boolean }>> {
  const { results } = await db
    .prepare(
      `SELECT cp.player_id, cp.name, cp.active FROM club_players cp
        WHERE cp.space_id IN (SELECT j.value FROM json_each(?1) AS j) ORDER BY cp.added_at, cp.rowid`,
    )
    .bind(JSON.stringify(spaceIds))
    .all<{ player_id: string; name: string; active: number }>();
  const out = new Map<string, { name: string; active: boolean }>();
  for (const r of results) {
    const had = out.get(r.player_id);
    if (!had) out.set(r.player_id, { name: r.name, active: r.active === 1 });
    else if (r.active === 1) had.active = true;
  }
  return out;
}

export async function rosterEntry(db: SqlDatabase, spaceId: string, playerId: string): Promise<RosterRow | null> {
  // (🪦 a player in the Graveyard is on no roster any more)
  return db
    .prepare(`${ROSTER_SELECT} WHERE cp.space_id = ?1 AND cp.player_id = ?2 AND cp.declined_at IS NULL AND NOT EXISTS (SELECT 1 FROM player_graveyard pg WHERE pg.player_id = cp.player_id)`)
    .bind(spaceId, playerId)
    .first<RosterRow>();
}

export const countRoster = async (db: SqlDatabase, spaceId: string): Promise<number> =>
  (await db.prepare('SELECT COUNT(*) AS n FROM club_players WHERE space_id = ?1').bind(spaceId).first<{ n: number }>())?.n ?? 0;

/** The active roster player under this (folded) name in the Club, if any. */
export async function rosterByName(db: SqlDatabase, spaceId: string, name: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT player_id FROM club_players WHERE space_id = ?1 AND name_key = ?2 AND active = 1')
    .bind(spaceId, nameKey(name))
    .first<{ player_id: string }>();
  return row?.player_id ?? null;
}

/** Which of these ids are on the Club's roster (active or not). */
export async function onRoster(db: SqlDatabase, spaceId: string, ids: string[]): Promise<Set<string>> {
  const { results } = await db
    .prepare('SELECT player_id FROM club_players WHERE space_id = ?1 AND player_id IN (SELECT j.value FROM json_each(?2) AS j)')
    .bind(spaceId, JSON.stringify(ids))
    .all<{ player_id: string }>();
  return new Set(results.map((r) => r.player_id));
}

/** The statement that makes a player (part of a batch) - with the name's 🔤 skeleton (migration 0016). */
export function insertPlayer(
  db: SqlDatabase,
  p: { id: string; name: string; email: string | null; phone: string | null; createdBy: string; now: number },
): SqlStatement {
  return db
    .prepare(
      `INSERT INTO players (id, display_name, name_key, user_id, email_norm, phone_norm, created_by, created_at, updated_at, name_skel)
       VALUES (?1, ?2, ?3, NULL, ?4, ?5, ?6, ?7, ?7, ?8)`,
    )
    .bind(p.id, p.name, nameKey(p.name), p.email, p.phone, p.createdBy, p.now, skeleton(p.name));
}

/**
 * Puts a player on a Club's roster under `name` (an owner's or manager's act - or `roles`', a 🎱 game starter's new
 * name to play - checked in the statement), or makes them active again under it. Throws NameTakenError when another
 * active player there has that name. `pending`: a new place ⏳ waits for approval (a player of a Club the adder
 * doesn't manage - 2026-12-09); a place declined before, or one the player took herself off, waits again whoever asks
 * (a super manager excepted) - one already held is simply made active again.
 */
export function rosterUpsert(
  db: SqlDatabase,
  input: { spaceId: string; playerId: string; name: string; actor: Actor; now: number; roles?: readonly SpaceRole[]; pending?: boolean },
): SqlStatement {
  // (asked again: waiting from the first request on, so the games recorded while it first waited still don't count)
  const again = '(club_players.declined_at IS NOT NULL OR club_players.left_at IS NOT NULL)';
  return db
    .prepare(
      `INSERT INTO club_players (space_id, player_id, name, name_key, active, added_by, added_at, updated_at, pending_since, pending_by, name_skel)
       SELECT ?1, ?2, ?3, ?4, 1, ?5, ?6, ?6, CASE WHEN ?8 = 1 THEN ?6 END, CASE WHEN ?8 = 1 THEN ?5 END, ?9
       WHERE ${live(1)} AND ${authority(1, 5, 7, input.roles ?? ['owner', 'manager'])}
         AND EXISTS (SELECT 1 FROM players p WHERE p.id = ?2 AND p.merged_into IS NULL)
       ON CONFLICT (space_id, player_id) DO UPDATE SET active = 1, updated_at = excluded.updated_at,
         name = CASE WHEN club_players.active = 1 THEN club_players.name ELSE excluded.name END,
         name_key = CASE WHEN club_players.active = 1 THEN club_players.name_key ELSE excluded.name_key END,
         name_skel = CASE WHEN club_players.active = 1 THEN club_players.name_skel ELSE excluded.name_skel END,
         pending_since = CASE WHEN ${again} AND ?7 = 0 THEN COALESCE(club_players.pending_since, excluded.updated_at)
                              WHEN ${again} THEN NULL ELSE club_players.pending_since END,
         pending_by = CASE WHEN ${again} AND ?7 = 0 THEN excluded.added_by WHEN ${again} THEN NULL ELSE club_players.pending_by END,
         left_at = CASE WHEN ?7 = 1 THEN NULL ELSE club_players.left_at END,
         declined_at = NULL`,
    )
    .bind(input.spaceId, input.playerId, input.name, nameKey(input.name), input.actor.userId, input.now, sm(input.actor), input.pending ? 1 : 0, skeleton(input.name));
}

/** Adds an existing player to the roster (`pending`: ⏳ waiting for approval). False when not allowed (or the Club or player went). */
export async function addToRoster(
  db: SqlDatabase,
  input: { spaceId: string; playerId: string; name: string; actor: Actor; now: number; pending?: boolean },
): Promise<boolean> {
  try {
    const [r] = await db.batch([rosterUpsert(db, input)]);
    return changes(r) >= 1;
  } catch (err) {
    if (isUnique(err)) throw new NameTakenError('taken');
    throw err;
  }
}

/** Makes a new player and puts them on the roster, in one transaction. Their id, or null when not allowed. */
export async function createRosterPlayer(
  db: SqlDatabase,
  input: { spaceId: string; name: string; email: string | null; phone: string | null; actor: Actor; now: number; roles?: readonly SpaceRole[] },
): Promise<string | null> {
  const id = newId();
  try {
    const [, added] = await db.batch([
      insertPlayer(db, { id, name: input.name, email: input.email, phone: input.phone, createdBy: input.actor.userId, now: input.now }),
      rosterUpsert(db, { spaceId: input.spaceId, playerId: id, name: input.name, actor: input.actor, now: input.now, roles: input.roles }),
      // (not allowed after all: the player made a moment ago goes again)
      db.prepare('DELETE FROM players WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM club_players WHERE player_id = ?1)').bind(id),
    ]);
    return changes(added) >= 1 ? id : null;
  } catch (err) {
    if (isUnique(err)) throw new NameTakenError('taken');
    throw err;
  }
}

/**
 * Renames a player in one Club, or takes them off / puts them back on its roster (games stay either way). Put back on
 * a roster she took herself off ("Remove me from this roster"): ⏳ waiting for her Accept again (a super manager excepted).
 */
export async function updateRoster(
  db: SqlDatabase,
  input: { spaceId: string; playerId: string; name: string | null; active: boolean | null; actor: Actor; now: number },
): Promise<boolean> {
  try {
    const r = await db
      .prepare(
        `UPDATE club_players SET
           name = COALESCE(?3, name), name_key = COALESCE(?4, name_key), name_skel = CASE WHEN ?3 IS NULL THEN name_skel ELSE ?9 END,
           active = COALESCE(?5, active), updated_at = ?6,
           pending_since = CASE WHEN ?5 = 1 AND active = 0 AND left_at IS NOT NULL AND pending_since IS NULL AND ?8 = 0 THEN ?6 ELSE pending_since END,
           pending_by = CASE WHEN ?5 = 1 AND active = 0 AND left_at IS NOT NULL AND pending_since IS NULL AND ?8 = 0 THEN ?7 ELSE pending_by END,
           left_at = CASE WHEN ?5 = 1 AND ?8 = 1 THEN NULL ELSE left_at END
         WHERE space_id = ?1 AND player_id = ?2 AND declined_at IS NULL AND ${live(1)} AND ${authority(1, 7, 8, ['owner', 'manager'])}`,
      )
      .bind(
        input.spaceId,
        input.playerId,
        input.name,
        input.name === null ? null : nameKey(input.name),
        input.active === null ? null : input.active ? 1 : 0,
        input.now,
        input.actor.userId,
        sm(input.actor),
        input.name === null ? null : skeleton(input.name),
      )
      .run();
    return changes(r) >= 1;
  } catch (err) {
    if (isUnique(err)) throw new NameTakenError('taken');
    throw err;
  }
}

/** A player's contact details as a manager entered them (the route checks who may). null clears one. */
export async function setContacts(db: SqlDatabase, playerId: string, email: string | null | undefined, phone: string | null | undefined, now: number): Promise<void> {
  await db
    .prepare(
      `UPDATE players SET
         email_norm = CASE WHEN ?2 = 1 THEN ?3 ELSE email_norm END,
         phone_norm = CASE WHEN ?4 = 1 THEN ?5 ELSE phone_norm END,
         updated_at = ?6
       WHERE id = ?1 AND merged_into IS NULL`,
    )
    .bind(playerId, email === undefined ? 0 : 1, email ?? null, phone === undefined ? 0 : 1, phone ?? null, now)
    .run();
}

// ---- linking a player to the account that is them --------------------------------------------

/** The player linked to this account (a merged one: whoever they were merged into), or null. */
export async function myPlayer(db: SqlDatabase, userId: string): Promise<PlayerRow | null> {
  const mine = await db.prepare(`SELECT ${PLAYER_COLUMNS} FROM players p WHERE p.user_id = ?1`).bind(userId).first<PlayerRow>();
  if (!mine) return null;
  return mine.merged_into ? await currentPlayer(db, mine.id) : mine;
}

export interface LinkSuggestionRow {
  player_id: string;
  name: string;
  space_id: string;
  space_name: string;
  serial: number | null;
  request: string | null;
}

/**
 * 🔗 "Is this you?" - the player this account might be, for it to ask a manager to link (2026-12-09, the signed-in night
 * test: a manager changed a player's email to his sock puppet's address and the sock puppet's GET /players/me linked
 * itself to her whole history). It no longer links anything: a player not merged, not linked, not in the Graveyard,
 * whose address (as a manager entered it) is this account's CONFIRMED address and whose phone - if both have one - is
 * the account's, on the roster of a live Club (their name there, that Club's name and serial); the oldest when several
 * qualify. Not one the account said isn't them, or whose request a manager turned down. `request`: 'pending' once asked.
 */
export async function linkSuggestion(
  db: SqlDatabase,
  user: { id: string; email: string; phone: string | null; email_verified_at: number | null },
): Promise<LinkSuggestionRow | null> {
  if (user.email_verified_at === null) return null;
  return db
    .prepare(
      `SELECT p.id AS player_id, cp.name, cp.space_id, s.name AS space_name, s.serial,
         (SELECT lr.status FROM player_link_requests lr WHERE lr.player_id = p.id AND lr.user_id = ?1) AS request
       FROM players p
       JOIN club_players cp ON cp.player_id = p.id AND ${heldPlace('cp')}
       JOIN spaces s ON s.id = cp.space_id AND s.deleted_at IS NULL
       WHERE p.email_norm = ?2 AND p.merged_into IS NULL AND p.user_id IS NULL
         AND (p.phone_norm IS NULL OR ?3 IS NULL OR p.phone_norm = ?3)
         AND NOT EXISTS (SELECT 1 FROM player_graveyard pg WHERE pg.player_id = p.id)
         AND NOT EXISTS (SELECT 1 FROM player_link_requests lr WHERE lr.player_id = p.id AND lr.user_id = ?1 AND lr.status <> 'pending')
         AND NOT EXISTS (SELECT 1 FROM players o WHERE o.user_id = ?1)
       ORDER BY p.created_at, p.id, cp.added_at, cp.space_id LIMIT 1`,
    )
    .bind(user.id, user.email.toLowerCase(), user.phone)
    .first<LinkSuggestionRow>();
}

/** A super manager takes a wrong link back (since 2026-12-09 nothing links by itself again: the account asks, a manager confirms). */
export async function unlinkPlayer(db: SqlDatabase, playerId: string, now: number): Promise<boolean> {
  const r = await db.prepare('UPDATE players SET user_id = NULL, updated_at = ?2 WHERE id = ?1 AND user_id IS NOT NULL').bind(playerId, now).run();
  return changes(r) >= 1;
}

// ---- sessions --------------------------------------------------------------------------------

export const SESSION_KINDS = ['day', 'race', 'tournament', 'league', 'practice', 'import'] as const;
export type SessionKind = (typeof SESSION_KINDS)[number];

export interface SessionRow {
  id: string;
  space_id: string;
  kind: SessionKind;
  label: string | null;
  day: string | null;
  started_at: number;
  ended_at: number | null;
  import_id: string | null;
  created_at: number;
  game_count?: number;
}

const SESSION_COLUMNS = 'cs.id, cs.space_id, cs.kind, cs.label, cs.day, cs.started_at, cs.ended_at, cs.import_id, cs.created_at';

/**
 * Sessions an admin starts - a tournament, a league (2026-12-08, the owner: admins "start games and tourneys, setup
 * leagues"); the others (a day, a race, practice) a 🎱 game starter too.
 */
export const ADMIN_SESSION_KINDS: readonly SessionKind[] = ['tournament', 'league', 'import'];
export function sessionStarters(kind: SessionKind): SpaceRole[] {
  return ADMIN_SESSION_KINDS.includes(kind) ? ['owner', 'manager'] : ['owner', 'manager', 'starter'];
}

/** A new session (a 'day' one is found or made: one per Club and day). Its id, or null when not allowed. */
export async function createSession(
  db: SqlDatabase,
  input: { spaceId: string; kind: SessionKind; label: string | null; day: string | null; startedAt: number; actor: Actor; now: number },
): Promise<string | null> {
  const id = newId();
  await db
    .prepare(
      `INSERT INTO club_sessions (id, space_id, kind, label, day, started_at, ended_at, import_id, created_by, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, NULL, NULL, ?7, ?8 WHERE ${live(2)} AND ${authority(2, 7, 9, sessionStarters(input.kind))}
       ON CONFLICT (space_id, day) WHERE kind = 'day' DO NOTHING`,
    )
    .bind(id, input.spaceId, input.kind, input.label, input.day, input.startedAt, input.actor.userId, input.now, sm(input.actor))
    .run();
  if (input.kind === 'day') {
    const found = await db
      .prepare("SELECT id FROM club_sessions WHERE space_id = ?1 AND kind = 'day' AND day = ?2")
      .bind(input.spaceId, input.day)
      .first<{ id: string }>();
    return found?.id ?? null;
  }
  const made = await db.prepare('SELECT id FROM club_sessions WHERE id = ?1').bind(id).first<{ id: string }>();
  return made?.id ?? null;
}

export async function findSession(db: SqlDatabase, spaceId: string, sessionId: string): Promise<SessionRow | null> {
  return db
    .prepare(
      `SELECT ${SESSION_COLUMNS}, (SELECT COUNT(*) FROM games g WHERE g.session_id = cs.id AND ${gameShownSql('g')}) AS game_count
       FROM club_sessions cs WHERE cs.id = ?1 AND cs.space_id = ?2`,
    )
    .bind(sessionId, spaceId)
    .first<SessionRow>();
}

/** A Club's sessions, newest first, keyset-paged by (started_at, id). */
export async function listSessions(db: SqlDatabase, spaceId: string, after: [number, string] | null, limit: number): Promise<SessionRow[]> {
  const [at, id] = after ?? [Number.MAX_SAFE_INTEGER, ''];
  const { results } = await db
    .prepare(
      `SELECT ${SESSION_COLUMNS}, (SELECT COUNT(*) FROM games g WHERE g.session_id = cs.id AND ${gameShownSql('g')}) AS game_count
       FROM club_sessions cs WHERE cs.space_id = ?1 AND (cs.started_at < ?2 OR (cs.started_at = ?2 AND (?3 = '' OR cs.id < ?3)))
       ORDER BY cs.started_at DESC, cs.id DESC LIMIT ?4`,
    )
    .bind(spaceId, at, id, limit)
    .all<SessionRow>();
  return results;
}

export async function updateSession(
  db: SqlDatabase,
  input: { spaceId: string; sessionId: string; kind: SessionKind; label: string | null | undefined; endedAt: number | null | undefined; actor: Actor },
): Promise<boolean> {
  // (the kind the caller saw decides who may: a tournament's or a league's, an admin's - sessionStarters)
  const r = await db
    .prepare(
      `UPDATE club_sessions SET
         label = CASE WHEN ?3 = 1 THEN ?4 ELSE label END,
         ended_at = CASE WHEN ?5 = 1 THEN ?6 ELSE ended_at END
       WHERE id = ?2 AND space_id = ?1 AND kind = ?9 AND ${live(1)} AND ${authority(1, 7, 8, sessionStarters(input.kind))}`,
    )
    .bind(
      input.spaceId,
      input.sessionId,
      input.label === undefined ? 0 : 1,
      input.label ?? null,
      input.endedAt === undefined ? 0 : 1,
      input.endedAt ?? null,
      input.actor.userId,
      sm(input.actor),
      input.kind,
    )
    .run();
  return changes(r) >= 1;
}

// ---- games -----------------------------------------------------------------------------------

/** A game ready to store: players by id, everything worked out (weight, dedup key, size). */
export interface PreparedGame {
  id: string;
  clientId: string | null;
  sessionId: string | null;
  day: string;
  playedAt: number;
  gameType: string | null;
  gameLabel: string | null;
  unit: string | null;
  target: number | null;
  isTeam: boolean;
  rotating: boolean;
  raceId: string | null;
  raceTarget: number | null;
  wonRace: boolean;
  raceCount: number | null;
  mvpId: string | null;
  durationMs: number | null;
  ballsLeft: number | null;
  pointsGap: number | null;
  skunk: boolean;
  weight: number;
  details: string | null;
  players: Array<{ id: string; won: boolean; name: string; score: number | null }>;
  /** The recording device's IANA time zone (a take-back's "today's pool day"); imports leave it out. */
  timeZone?: string | null;
  /** 🎱 Its virtual table (src/club-tables.ts) and its rack number in its race - a live game's; imports leave them out. */
  tableId?: string | null;
  rackNo?: number | null;
}

/** The same game, whoever stores it: its time and both sides' players. */
export function dedupKey(playedAt: number, winners: string[], losers: string[]): string {
  const side = (ids: string[]) => [...ids].sort().join(',');
  return createHash('sha256').update(`game:${playedAt}:${side(winners)}|${side(losers)}`, 'utf8').digest('hex');
}

export function gameSize(g: Pick<PreparedGame, 'players' | 'details' | 'gameLabel' | 'clientId' | 'raceId' | 'gameType'>): number {
  const text = (s: string | null) => (s === null ? 0 : Buffer.byteLength(s, 'utf8'));
  // (the games row's text twice: a row of a few KB leaves the rest of its 4 KB page unused, measured up to 1.9 times
  // its text; the client id once more for its index; a name half again, for the same reason in game_players)
  const rowText = text(g.clientId) + text(g.raceId) + text(g.gameType) + text(g.gameLabel) + text(g.details);
  return (
    GAME_ROW_BYTES +
    2 * rowText +
    text(g.clientId) +
    g.players.reduce((sum, p) => sum + GAME_PLAYER_ROW_BYTES + Math.ceil(1.5 * text(p.name)), 0)
  );
}

export type InsertOutcome =
  | { kind: 'ok'; inserted: string[] }
  /** (C1.2) the same rack, scored on another device - the stored game's id */
  | { kind: 'duplicate'; gameId: string }
  | { kind: 'not_allowed' }
  | { kind: 'full' }
  | { kind: 'quota'; gamesBytes: number; adding: number }
  | { kind: 'not_on_roster' };

/**
 * Stores finished games in a Club, in one transaction: their day sessions (found or made), the games themselves -
 * a game already stored (the same client id in this Club, or the same game anywhere: dedup_key) is skipped - their
 * players, the Club's counts, and the ratings epoch (their moves are worked out by settleRatings next). Only an
 * owner, a manager or a super manager, only in a live Club under MAX_GAMES_PER_CLUB, only with players on its
 * roster: checked in the statements themselves.
 */
export async function insertGames(
  db: SqlDatabase,
  input: {
    spaceId: string;
    actor: Actor;
    games: PreparedGame[];
    source: 'live' | 'import';
    importId: string | null;
    now: number;
    maxGames?: number;
    /** What a Club's games may take in all (counted as gameSize counts them): SPACE_QUOTA_BYTES, besides its documents. */
    maxBytes: number;
    /**
     * ⏳ The games wait for the Club's owner (2026-12-09 - the routes decide): 'late' (sent more than 12 hours after
     * they were played), 'burst' (past 60 an hour from one member), 'import' (a backup the owner didn't merge). Stored
     * counted = 0 whatever the Club's ratings.
     */
    held?: HeldKind | null;
  },
): Promise<InsertOutcome> {
  const { spaceId, actor, games, now } = input;
  if (games.length === 0) return { kind: 'ok', inserted: [] };
  // (a game played now: a 🎱 game starter's to record too; an import of a backup, an admin's)
  const recorders: SpaceRole[] = input.source === 'live' ? ['owner', 'manager', 'starter'] : ['owner', 'manager'];
  const n = games.length;
  const days = new Map<string, number>();
  // (the day sessions the games without a session of their own go into - found or made)
  for (const g of games) if (!g.sessionId && (!days.has(g.day) || g.playedAt < days.get(g.day)!)) days.set(g.day, g.playedAt);
  const dayRows = [...days].map(([day, at]) => ({ id: newId(), day, at }));
  const gameRows = games.map((g, k) => ({
    k,
    id: g.id,
    client: g.clientId,
    session: g.sessionId,
    day: g.day,
    dedup: dedupKey(g.playedAt, g.players.filter((p) => p.won).map((p) => p.id), g.players.filter((p) => !p.won).map((p) => p.id)),
    at: g.playedAt,
    type: g.gameType,
    label: g.gameLabel,
    unit: g.unit,
    target: g.target,
    team: g.isTeam ? 1 : 0,
    rot: g.rotating ? 1 : 0,
    race: g.raceId,
    rt: g.raceTarget,
    wr: g.wonRace ? 1 : 0,
    rc: g.raceCount,
    mvp: g.mvpId,
    dur: g.durationMs,
    bl: g.ballsLeft,
    pg: g.pointsGap,
    sk: g.skunk ? 1 : 0,
    w: g.weight,
    det: g.details,
    size: gameSize(g),
    tz: g.timeZone ?? null,
    tbl: g.tableId ?? null,
    rack: g.rackNo ?? null,
    // (the C1.2 duplicate rule's: the sending device - "<device>:<ts>" - and every player of the game)
    dev: clientDevice(g.clientId),
    pl: g.players.map((p) => p.id),
  }));
  const playerRows = games.flatMap((g) => g.players.map((p) => ({ g: g.id, p: p.id, w: p.won ? 1 : 0, n: p.name, s: p.score })));
  const adding = gameRows.reduce((sum, g) => sum + g.size, 0);
  const ids = JSON.stringify(games.map((g) => g.id));
  // (a game's session: its own, else its day's - found or made by the statement before)
  const sessionOf = `COALESCE((SELECT s.id FROM club_sessions s WHERE s.space_id = ?2 AND s.id = json_extract(j.value, '$.session')),
                    (SELECT s.id FROM club_sessions s WHERE s.space_id = ?2 AND s.kind = 'day' AND s.day = json_extract(j.value, '$.day')))`;
  // (C1.2, 2026-12-09 - beside the client id and dedup key below: the same rack already scored on another device - the
  // same race and rack number, or the same players in the same session within 5 seconds - is never stored twice; a
  // live game's rule, src/club-tables.ts sameRackSql)
  const sameRack = sameRackSql({
    space: '?2',
    at: "json_extract(j.value, '$.at')",
    device: "json_extract(j.value, '$.dev')",
    race: "json_extract(j.value, '$.race')",
    rack: "json_extract(j.value, '$.rack')",
    session: sessionOf,
    players: "json_extract(j.value, '$.pl')",
  });
  const statements: SqlStatement[] = [
    // (every player must be on this Club's roster - a player merged away a moment ago isn't: the batch fails)
    db
      .prepare(
        `UPDATE counters SET value = CASE WHEN NOT EXISTS (
             SELECT 1 FROM json_each(?1) AS j
             WHERE NOT EXISTS (SELECT 1 FROM club_players cp WHERE cp.space_id = ?2 AND cp.player_id = json_extract(j.value, '$.p')))
           THEN value + ?3 ELSE NULL END
         WHERE name = 'game_ord'`,
      )
      .bind(JSON.stringify(playerRows), spaceId, n),
    db
      .prepare(
        `INSERT INTO club_sessions (id, space_id, kind, label, day, started_at, ended_at, import_id, created_by, created_at)
         SELECT json_extract(j.value, '$.id'), ?2, 'day', NULL, json_extract(j.value, '$.day'), json_extract(j.value, '$.at'), NULL, ?3, ?4, ?5
         FROM json_each(?1) AS j WHERE ${live(2)} AND ${authority(2, 4, 6, recorders)}
         ON CONFLICT (space_id, day) WHERE kind = 'day' DO UPDATE SET started_at = min(club_sessions.started_at, excluded.started_at)`,
      )
      .bind(JSON.stringify(dayRows), spaceId, input.importId, actor.userId, now, sm(actor)),
    db
      .prepare(
        `INSERT INTO games (id, space_id, session_id, client_id, dedup_key, played_at, ord, game_type, game_label, unit, target,
           is_team, rotating, race_id, race_target, won_race, race_count, mvp_player_id, duration_ms, balls_left, points_gap, skunk,
           weight, source, import_id, details, size, counted, recorded_by, recorded_at, held, time_zone, table_id, rack_no)
         SELECT json_extract(j.value, '$.id'), ?2, ${sessionOf},
           json_extract(j.value, '$.client'), json_extract(j.value, '$.dedup'), json_extract(j.value, '$.at'),
           (SELECT value FROM counters WHERE name = 'game_ord') - (?3 - 1 - json_extract(j.value, '$.k')),
           json_extract(j.value, '$.type'), json_extract(j.value, '$.label'), json_extract(j.value, '$.unit'), json_extract(j.value, '$.target'),
           json_extract(j.value, '$.team'), json_extract(j.value, '$.rot'), json_extract(j.value, '$.race'), json_extract(j.value, '$.rt'),
           json_extract(j.value, '$.wr'), json_extract(j.value, '$.rc'), json_extract(j.value, '$.mvp'), json_extract(j.value, '$.dur'),
           json_extract(j.value, '$.bl'), json_extract(j.value, '$.pg'), json_extract(j.value, '$.sk'), json_extract(j.value, '$.w'),
           ?4, ?5, json_extract(j.value, '$.det'), json_extract(j.value, '$.size'),
           (SELECT CASE WHEN cs.ratings_mode = 'counted' AND ?12 IS NULL THEN 1 ELSE 0 END FROM spaces cs WHERE cs.id = ?2), ?6, ?7,
           ?12, json_extract(j.value, '$.tz'),
           (SELECT ct.id FROM club_tables ct WHERE ct.id = json_extract(j.value, '$.tbl') AND ct.space_id = ?2), json_extract(j.value, '$.rack')
         FROM json_each(?1) AS j
         WHERE ${live(2)} AND ${authority(2, 6, 8, recorders)}
           AND (SELECT game_count FROM spaces WHERE id = ?2) + ?3 <= ?9
           AND (SELECT games_bytes FROM spaces WHERE id = ?2) + ?10 <= ?11
           AND NOT (?4 = 'live' AND EXISTS (SELECT 1 FROM games dg WHERE ${sameRack}))
         ON CONFLICT DO NOTHING`,
      )
      .bind(
        JSON.stringify(gameRows),
        spaceId,
        n,
        input.source,
        input.importId,
        actor.userId,
        now,
        sm(actor),
        input.maxGames ?? MAX_GAMES_PER_CLUB,
        adding,
        input.maxBytes,
        input.held ?? null,
      ),
    db
      .prepare(
        `INSERT INTO game_players (game_id, player_id, won, name, score, played_at, ord, counted)
         SELECT g.id, json_extract(j.value, '$.p'), json_extract(j.value, '$.w'), json_extract(j.value, '$.n'), json_extract(j.value, '$.s'),
           g.played_at, g.ord, g.counted
         FROM json_each(?1) AS j JOIN games g ON g.id = json_extract(j.value, '$.g')
         WHERE g.space_id = ?2 AND g.recorded_at = ?3`,
      )
      .bind(JSON.stringify(playerRows), spaceId, now),
    db
      .prepare(
        `UPDATE spaces SET
           game_count = game_count + (SELECT COUNT(*) FROM games g WHERE g.id IN (SELECT j.value FROM json_each(?2) AS j)),
           games_bytes = games_bytes + (SELECT COALESCE(SUM(g.size), 0) FROM games g WHERE g.id IN (SELECT j.value FROM json_each(?2) AS j))
         WHERE id = ?1`,
      )
      .bind(spaceId, ids),
    bumpRatingsEpoch(db),
  ];
  try {
    await db.batch(statements);
  } catch (err) {
    if (err instanceof Error && /NOT NULL constraint failed/i.test(err.message)) return { kind: 'not_on_roster' };
    throw err;
  }
  const { results } = await db
    .prepare('SELECT id FROM games WHERE id IN (SELECT j.value FROM json_each(?1) AS j)')
    .bind(ids)
    .all<{ id: string }>();
  const inserted = new Set(results.map((r) => r.id));
  if (inserted.size === 0) {
    const allowed = await db
      .prepare(`SELECT ${live(1)} AND ${authority(1, 2, 3, recorders)} AS ok`)
      .bind(spaceId, actor.userId, sm(actor))
      .first<{ ok: number }>();
    if (!allowed?.ok) return { kind: 'not_allowed' };
    const count = await db.prepare('SELECT game_count, games_bytes FROM spaces WHERE id = ?1').bind(spaceId).first<{ game_count: number; games_bytes: number }>();
    if ((count?.game_count ?? 0) + n > (input.maxGames ?? MAX_GAMES_PER_CLUB)) return { kind: 'full' };
    if ((count?.games_bytes ?? 0) + adding > input.maxBytes) return { kind: 'quota', gamesBytes: count?.games_bytes ?? 0, adding };
    // (a live game left out by the C1.2 rule - not its own client id or the same game again, which the route answers as
    // before: the same rack scored on another device)
    if (input.source === 'live' && n === 1) {
      const g = games[0]!;
      const same = await db
        .prepare('SELECT 1 FROM games WHERE (space_id = ?1 AND client_id IS ?2 AND ?2 IS NOT NULL) OR dedup_key = ?3')
        .bind(spaceId, g.clientId, gameRows[0]!.dedup)
        .first();
      if (!same) {
        const day = await db.prepare("SELECT id FROM club_sessions WHERE space_id = ?1 AND (id = ?2 OR (kind = 'day' AND day = ?3)) ORDER BY id = ?2 DESC LIMIT 1").bind(spaceId, g.sessionId, g.day).first<{ id: string }>();
        const gameId = await sameRackElsewhere(db, { spaceId, playedAt: g.playedAt, clientId: g.clientId, raceId: g.raceId, rackNo: g.rackNo ?? null, sessionId: day?.id ?? null, players: g.players.map((p) => p.id) });
        if (gameId) return { kind: 'duplicate', gameId };
      }
    }
  }
  return { kind: 'ok', inserted: games.map((g) => g.id).filter((id) => inserted.has(id)) };
}

export interface GameRow {
  id: string;
  space_id: string;
  session_id: string | null;
  client_id: string | null;
  played_at: number;
  ord: number;
  game_type: string | null;
  game_label: string | null;
  unit: string | null;
  target: number | null;
  is_team: number;
  rotating: number;
  race_id: string | null;
  race_target: number | null;
  won_race: number;
  race_count: number | null;
  mvp_player_id: string | null;
  duration_ms: number | null;
  balls_left: number | null;
  points_gap: number | null;
  skunk: number;
  weight: number;
  source: string;
  details: string | null;
  counted: number;
  recorded_at: number;
  voided_at: number | null;
  // (2026-12-09, migration 0011: who recorded it, who took it back and why, ⏳ held for the owner, the device's zone)
  recorded_by: string | null;
  voided_by: string | null;
  void_reason: string | null;
  void_role: VoidRole | null;
  held: HeldKind | null;
  import_id: string | null;
  time_zone: string | null;
  /** Its session's day (a 'day' session's pool day), when it has one. */
  session_day: string | null;
  // (2026-12-09, migration 0017: its 🎱 virtual table, and its rack number in its race)
  table_id: string | null;
  rack_no: number | null;
}

const GAME_COLUMNS = `g.id, g.space_id, g.session_id, g.client_id, g.played_at, g.ord, g.game_type, g.game_label, g.unit, g.target,
  g.is_team, g.rotating, g.race_id, g.race_target, g.won_race, g.race_count, g.mvp_player_id, g.duration_ms, g.balls_left,
  g.points_gap, g.skunk, g.weight, g.source, g.details, g.counted, g.recorded_at, g.voided_at,
  g.recorded_by, g.voided_by, g.void_reason, g.void_role, g.held, g.import_id, g.time_zone, g.table_id, g.rack_no,
  (SELECT gss.day FROM club_sessions gss WHERE gss.id = g.session_id) AS session_day`;

export async function findGame(db: SqlDatabase, spaceId: string, gameId: string): Promise<GameRow | null> {
  return db.prepare(`SELECT ${GAME_COLUMNS} FROM games g WHERE g.id = ?1 AND g.space_id = ?2`).bind(gameId, spaceId).first<GameRow>();
}

export async function findGameByClientId(db: SqlDatabase, spaceId: string, clientId: string): Promise<GameRow | null> {
  return db.prepare(`SELECT ${GAME_COLUMNS} FROM games g WHERE g.space_id = ?1 AND g.client_id = ?2`).bind(spaceId, clientId).first<GameRow>();
}

/** The stored copy of the same game, if it is in this Club (the answer never says whether it's in another). */
export async function findGameByDedup(db: SqlDatabase, spaceId: string, key: string): Promise<GameRow | null> {
  return db.prepare(`SELECT ${GAME_COLUMNS} FROM games g WHERE g.dedup_key = ?1 AND g.space_id = ?2`).bind(key, spaceId).first<GameRow>();
}

/**
 * A game's balls left and skunk, sent after it (C4, 2026-12-09: a game goes the moment it's won; what's typed in on the
 * win banner follows as this update of the same game): only those two fields, on a game not taken back, by the account
 * that recorded it (still one who records games) or an owner, manager or super manager - checked in the statement.
 * Nothing else moves: the weight comes from the game type, target and unit alone (js/lib/rating.js gameWeight), so the
 * ratings stay as they are; the Leaderboard reads both when asked. True when written.
 */
export async function finishGame(
  db: SqlDatabase,
  input: { spaceId: string; gameId: string; actor: Actor; ballsLeft: number | null | undefined; skunk: boolean | undefined },
): Promise<boolean> {
  const r = await db
    .prepare(
      `UPDATE games SET balls_left = CASE WHEN ?4 = 1 THEN ?5 ELSE balls_left END, skunk = CASE WHEN ?6 = 1 THEN ?7 ELSE skunk END
       WHERE id = ?1 AND space_id = ?2 AND voided_at IS NULL AND ${live(2)}
         AND (${authority(2, 3, 8, ['owner', 'manager'])} OR (recorded_by = ?3 AND ${authority(2, 3, 8, ['owner', 'manager', 'starter'])}))`,
    )
    .bind(
      input.gameId,
      input.spaceId,
      input.actor.userId,
      input.ballsLeft === undefined ? 0 : 1,
      input.ballsLeft ?? null,
      input.skunk === undefined ? 0 : 1,
      input.skunk ? 1 : 0,
      sm(input.actor),
    )
    .run();
  return changes(r) >= 1;
}

export interface GamePlayerRow {
  game_id: string;
  player_id: string;
  won: number;
  name: string;
  score: number | null;
  rating_before: number | null;
  rating_after: number | null;
  delta: number | null;
}

export async function playersOfGames(db: SqlDatabase, gameIds: string[]): Promise<Map<string, GamePlayerRow[]>> {
  const out = new Map<string, GamePlayerRow[]>();
  for (let i = 0; i < gameIds.length; i += 500) {
    const { results } = await db
      .prepare(
        `SELECT game_id, player_id, won, name, score, rating_before, rating_after, delta FROM game_players
         WHERE game_id IN (SELECT j.value FROM json_each(?1) AS j) ORDER BY game_id, won DESC, name`,
      )
      .bind(JSON.stringify(gameIds.slice(i, i + 500)))
      .all<GamePlayerRow>();
    for (const r of results) {
      const list = out.get(r.game_id);
      if (list) list.push(r);
      else out.set(r.game_id, [r]);
    }
  }
  return out;
}

/** A Club's games, newest first, keyset-paged by (played_at, ord); voided ones only when asked. */
export async function listGames(
  db: SqlDatabase,
  input: {
    spaceId: string;
    sessionId: string | null;
    from: number;
    to: number;
    after: [number, number] | null;
    limit: number;
    includeVoided: boolean;
    /** ⏳ games held for the owner too (whoever records games sees them; players don't, until they count) */
    includeHeld: boolean;
  },
): Promise<GameRow[]> {
  const [at, ord] = input.after ?? [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER];
  const { results } = await db
    .prepare(
      `SELECT ${GAME_COLUMNS} FROM games g
       WHERE g.space_id = ?1 AND (?2 IS NULL OR g.session_id = ?2) AND g.played_at >= ?3 AND g.played_at < ?4
         AND (g.played_at < ?5 OR (g.played_at = ?5 AND g.ord < ?6))
         AND (?8 = 1 OR g.voided_at IS NULL)
         AND (?9 = 1 OR g.held IS NULL)
       ORDER BY g.played_at DESC, g.ord DESC LIMIT ?7`,
    )
    .bind(input.spaceId, input.sessionId, input.from, input.to, at, ord, input.limit, input.includeVoided ? 1 : 0, input.includeHeld ? 1 : 0)
    .all<GameRow>();
  return results;
}

// ---- ↩ take-backs, ↺ put-backs, ⏳ games held for the owner (2026-12-09, the signed-in night test: a cheating
// manager took back a rival's real losses with no trace of whose, why or how to undo it, and inflated ratings with
// back-dated games and a fake backup; a game starter's own take-backs never reached the Club - migration 0011) ----

/** ⏳ Why a game waits for the Club's owner: sent > 12 h late, past 60 an hour from one member, a backup not the owner's. */
export type HeldKind = 'late' | 'burst' | 'import';
/** Who took a game back: the Club's owner, a manager, a 🎱 game starter (their own games), a super manager. */
export type VoidRole = 'owner' | 'manager' | 'starter' | 'super';
/** Games taken back in one go, at most (POST .../games/void-many, an import's games taken back: chunked in one batch). */
const VOID_CHUNK = 400;

/** The games of `ids` that this take-back (at `now`, by `actor`) voided - a SELECT for later statements of its batch. */
function voidedNow(idsParam: number, nowParam: number, actorParam: number): string {
  return `SELECT id FROM games WHERE id IN (SELECT j.value FROM json_each(?${idsParam}) AS j) AND voided_at = ?${nowParam} AND voided_by = ?${actorParam}`;
}

/**
 * Takes games back, in one transaction: they stop counting at once - ratings, the Leaderboard, histories - their
 * players' ratings are worked out again from them on (rating_dirty), and they're kept, marked voided, with why
 * (`reason`; null: "held:<why it waited>", the owner's ⏳ Take them back) and in what role. Checked in the statements:
 * a live Club, someone holding one of `roles` there (or a super manager), and - `ownOnly` - only games they recorded
 * themselves (a manager's or a game starter's own take-back). Each player gets a line in "Changes to my record"
 * (`record`), and an open request to take the game back is settled (`requestStatus`: 'approved' when this is its
 * answer, else 'closed'). The ids voided.
 */
export async function voidGames(
  db: SqlDatabase,
  input: {
    spaceId: string;
    gameIds: string[];
    actor: Actor;
    now: number;
    reason: string | null;
    role: VoidRole;
    roles: readonly SpaceRole[];
    ownOnly: boolean;
    record: boolean;
    requestStatus?: 'approved' | 'closed';
  },
): Promise<string[]> {
  const { spaceId, actor, now } = input;
  const ids = [...new Set(input.gameIds)];
  if (ids.length === 0) return [];
  const statements: SqlStatement[] = [];
  for (let i = 0; i < ids.length; i += VOID_CHUNK) {
    const chunk = JSON.stringify(ids.slice(i, i + VOID_CHUNK));
    statements.push(
      db
        .prepare(
          `UPDATE games SET voided_at = ?3, voided_by = ?4, counted = 0,
             void_reason = CASE WHEN ?6 IS NULL THEN 'held:' || COALESCE(held, '') ELSE ?6 END, void_role = ?7
           WHERE space_id = ?1 AND id IN (SELECT j.value FROM json_each(?2) AS j) AND voided_at IS NULL
             AND ${live(1)} AND ${authority(1, 4, 5, input.roles)} AND (?8 = 0 OR recorded_by = ?4)`,
        )
        .bind(spaceId, chunk, now, actor.userId, sm(actor), input.reason, input.role, input.ownOnly ? 1 : 0),
      ...uncountStatements(db, voidedNow(1, 2, 3), [chunk, now, actor.userId]),
    );
    if (input.record) {
      statements.push(
        db
          .prepare(
            `INSERT INTO record_changes (player_id, space_id, game_id, kind, actor_user_id, role, reason, created_at)
             SELECT gp.player_id, ?4, gp.game_id, 'voided', ?3, ?5, g.void_reason, ?2
             FROM game_players gp JOIN games g ON g.id = gp.game_id WHERE gp.game_id IN (${voidedNow(1, 2, 3)})`,
          )
          .bind(chunk, now, actor.userId, spaceId, input.role),
      );
    }
    statements.push(
      db
        .prepare(
          `UPDATE game_void_requests SET status = ?4, decided_by = ?3, decided_at = ?2
           WHERE status = 'pending' AND game_id IN (${voidedNow(1, 2, 3)})`,
        )
        .bind(chunk, now, actor.userId, input.requestStatus ?? 'closed'),
    );
  }
  // (counted again from the rows: games taken back no longer take a place under MAX_GAMES_PER_CLUB)
  statements.push(
    db.prepare('UPDATE spaces SET game_count = (SELECT COUNT(*) FROM games g WHERE g.space_id = ?1 AND g.voided_at IS NULL) WHERE id = ?1').bind(spaceId),
  );
  await db.batch(statements);
  const voided: string[] = [];
  for (let i = 0; i < ids.length; i += VOID_CHUNK) {
    const { results } = await db.prepare(voidedNow(1, 2, 3)).bind(JSON.stringify(ids.slice(i, i + VOID_CHUNK)), now, actor.userId).all<{ id: string }>();
    voided.push(...results.map((r) => r.id));
  }
  return voided;
}

/**
 * One game taken back by its Club's owner or a manager (the shape the tests and older callers use): voidGames with no
 * reason given. False when not allowed, not in this Club, or voided already.
 */
export async function voidGame(
  db: SqlDatabase,
  input: { spaceId: string; gameId: string; actor: Actor; now: number; reason?: string; role?: VoidRole },
): Promise<boolean> {
  const done = await voidGames(db, {
    spaceId: input.spaceId,
    gameIds: [input.gameId],
    actor: input.actor,
    now: input.now,
    reason: input.reason ?? 'test',
    role: input.role ?? (input.actor.siteManager ? 'super' : 'owner'),
    roles: ['owner', 'manager'],
    ownOnly: false,
    record: true,
  });
  return done.length === 1;
}

/**
 * ↺ Puts a game taken back back (the Club's owner or a super manager - checked here): not voided any more, counted again
 * when the rules say so (gameCountsSql: in a ⏳ Club, or ⏳ held, it still doesn't), its players' moves worked out
 * afresh by settleRatings; each player gets a "Changes to my record" line. False when not allowed or not voided.
 */
export async function restoreGame(db: SqlDatabase, input: { spaceId: string; gameId: string; actor: Actor; now: number; role: VoidRole }): Promise<boolean> {
  const { spaceId, gameId, actor, now } = input;
  const allowed = `EXISTS (SELECT 1 FROM games rg WHERE rg.id = ?2 AND rg.space_id = ?1 AND rg.voided_at IS NOT NULL) AND ${live(1)} AND ${authority(1, 3, 4, ['owner'])}`;
  const results = await db.batch([
    // (the lines first, while the game still says voided - the same condition as the update right after)
    db
      .prepare(
        `INSERT INTO record_changes (player_id, space_id, game_id, kind, actor_user_id, role, reason, created_at)
         SELECT gp.player_id, ?1, ?2, 'restored', ?3, ?6, NULL, ?5 FROM game_players gp WHERE gp.game_id = ?2 AND ${allowed}`,
      )
      .bind(spaceId, gameId, actor.userId, sm(actor), now, input.role),
    db
      .prepare(`UPDATE games SET voided_at = NULL, voided_by = NULL, void_reason = NULL, void_role = NULL WHERE id = ?2 AND space_id = ?1 AND ${allowed}`)
      .bind(spaceId, gameId, actor.userId, sm(actor)),
    ...recountStatements(db, 'g.id = ?1', [gameId]),
    db.prepare('UPDATE spaces SET game_count = (SELECT COUNT(*) FROM games g WHERE g.space_id = ?1 AND g.voided_at IS NULL) WHERE id = ?1').bind(spaceId),
  ]);
  return changes(results[1]) >= 1;
}

/** A Club's games ⏳ held for its owner, the late and burst ones (oldest sent first), not taken back. */
export async function heldGames(db: SqlDatabase, spaceId: string, limit: number): Promise<GameRow[]> {
  const { results } = await db
    .prepare(
      `SELECT ${GAME_COLUMNS} FROM games g WHERE g.space_id = ?1 AND g.held IN ('late', 'burst') AND g.voided_at IS NULL
       ORDER BY g.recorded_at, g.ord LIMIT ?2`,
    )
    .bind(spaceId, limit)
    .all<GameRow>();
  return results;
}

export interface HeldImportRow {
  import_id: string;
  recorded_by: string | null;
  games: number;
  held: number;
  first_at: number;
  last_at: number;
  sent_at: number;
}

/**
 * The backups merged into a Club, one row per import (its games not taken back): who sent it, its games' dates, how
 * many, how many ⏳ wait for the owner - `onlyHeld`: the ones waiting (the owner's "Imports to approve").
 */
export async function clubImports(db: SqlDatabase, spaceId: string, onlyHeld: boolean): Promise<HeldImportRow[]> {
  const { results } = await db
    .prepare(
      `SELECT g.import_id, MIN(g.recorded_by) AS recorded_by, COUNT(*) AS games, SUM(CASE WHEN g.held = 'import' THEN 1 ELSE 0 END) AS held,
         MIN(g.played_at) AS first_at, MAX(g.played_at) AS last_at, MIN(g.recorded_at) AS sent_at
       FROM games g WHERE g.space_id = ?1 AND g.voided_at IS NULL AND g.import_id IS NOT NULL AND (?2 = 0 OR g.held = 'import')
       GROUP BY g.import_id ORDER BY sent_at LIMIT 100`,
    )
    .bind(spaceId, onlyHeld ? 1 : 0)
    .all<HeldImportRow>();
  return results;
}

/** Which held games: these ids (the owner's ⏳ Late games as listed), or one backup's. As SQL over `g` (?1 the Club, ?2 the value). */
export type HeldPick = { gameIds: string[] } | { importId: string };
function heldScope(pick: HeldPick): { sql: string; value: string } {
  return 'importId' in pick
    ? { sql: `g.space_id = ?1 AND g.import_id = ?2 AND g.held = 'import'`, value: pick.importId }
    : { sql: `g.space_id = ?1 AND g.id IN (SELECT j.value FROM json_each(?2) AS j) AND g.held IN ('late', 'burst')`, value: JSON.stringify(pick.gameIds) };
}

/**
 * ⏳ Count them: held games of a Club stop waiting (the owner or a super manager - checked here) and count from now on
 * as the rules say (recountStatements; their moves worked out by settleRatings). How many.
 */
export async function countHeldGames(db: SqlDatabase, input: { spaceId: string; pick: HeldPick; actor: Actor }): Promise<number> {
  const { sql, value } = heldScope(input.pick);
  const results = await db.batch([
    db
      .prepare(`UPDATE games AS g SET held = NULL WHERE ${sql} AND g.voided_at IS NULL AND ${live(1)} AND ${authority(1, 3, 4, ['owner'])}`)
      .bind(input.spaceId, value, input.actor.userId, sm(input.actor)),
    // (just those games: the import's, or the ids listed - the held ones among them stay held)
    ...recountStatements(db, 'importId' in input.pick ? 'g.space_id = ?1 AND g.import_id = ?2' : 'g.space_id = ?1 AND g.id IN (SELECT j.value FROM json_each(?2) AS j)', [input.spaceId, value]),
  ]);
  return changes(results[0]);
}

/** The ids of the held games a pick names (still held, not taken back) - what ⏳ Take them back voids. */
export async function heldGameIds(db: SqlDatabase, spaceId: string, pick: HeldPick): Promise<string[]> {
  const { sql, value } = heldScope(pick);
  const { results } = await db.prepare(`SELECT g.id FROM games g WHERE ${sql} AND g.voided_at IS NULL LIMIT 60000`).bind(spaceId, value).all<{ id: string }>();
  return results.map((r) => r.id);
}

/** A bulk take-back's criteria (POST .../games/void-many): every one given must match. */
export interface GamePick {
  gameIds?: string[];
  sessionId?: string;
  recordedBy?: string;
  importId?: string;
  /** played before this time (the Club's creation) */
  playedBefore?: number;
  /** sent (recorded_at) at or after / before */
  sentAfter?: number;
  sentBefore?: number;
}

/** A Club's games not taken back that match a pick, oldest first, at most `limit` - what a take-back needs of each. */
export async function gamesMatching(
  db: SqlDatabase,
  spaceId: string,
  pick: GamePick,
  limit: number,
): Promise<Array<Pick<GameRow, 'id' | 'recorded_by' | 'played_at' | 'time_zone' | 'session_day'>>> {
  const { results } = await db
    .prepare(
      `SELECT g.id, g.recorded_by, g.played_at, g.time_zone, (SELECT gss.day FROM club_sessions gss WHERE gss.id = g.session_id) AS session_day
       FROM games g
       WHERE g.space_id = ?1 AND g.voided_at IS NULL
         AND (?2 IS NULL OR g.id IN (SELECT j.value FROM json_each(?2) AS j))
         AND (?3 IS NULL OR g.session_id = ?3)
         AND (?4 IS NULL OR g.recorded_by = ?4)
         AND (?5 IS NULL OR g.import_id = ?5)
         AND (?6 IS NULL OR g.played_at < ?6)
         AND (?7 IS NULL OR g.recorded_at >= ?7)
         AND (?8 IS NULL OR g.recorded_at < ?8)
       ORDER BY g.played_at, g.ord LIMIT ?9`,
    )
    .bind(
      spaceId,
      pick.gameIds ? JSON.stringify(pick.gameIds) : null,
      pick.sessionId ?? null,
      pick.recordedBy ?? null,
      pick.importId ?? null,
      pick.playedBefore ?? null,
      pick.sentAfter ?? null,
      pick.sentBefore ?? null,
      limit,
    )
    .all<Pick<GameRow, 'id' | 'recorded_by' | 'played_at' | 'time_zone' | 'session_day'>>();
  return results;
}

/** How many games a member recorded in a Club since `since` (the burst limit: 60 an hour - every game they sent counts). */
export async function gamesRecordedSince(db: SqlDatabase, spaceId: string, userId: string, since: number): Promise<number> {
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM games WHERE space_id = ?1 AND recorded_by = ?2 AND recorded_at > ?3')
    .bind(spaceId, userId, since)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

// ---- take-backs that wait for someone allowed to decide them ----

export interface VoidRequestRow {
  id: string;
  space_id: string;
  game_id: string;
  requested_by: string | null;
  requester_role: 'manager' | 'starter';
  needs: 'manager' | 'owner';
  reason: string;
  status: 'pending' | 'approved' | 'declined' | 'closed';
  created_at: number;
  decided_by: string | null;
  decided_at: number | null;
}

const REQUEST_COLUMNS = 'r.id, r.space_id, r.game_id, r.requested_by, r.requester_role, r.needs, r.reason, r.status, r.created_at, r.decided_by, r.decided_at';

/**
 * Asks for take-backs someone else has to allow (a manager's of a game not his own or not today's: the owner's; a game
 * starter's: a manager's), in one transaction. One open request per game: a game already asked about keeps the request
 * waiting for it. The requester's role is checked here. The ids of the games asked about now (not those already waiting).
 */
export async function requestVoids(
  db: SqlDatabase,
  input: { spaceId: string; gameIds: string[]; actor: Actor; role: 'manager' | 'starter'; needs: 'manager' | 'owner'; reason: string; now: number },
): Promise<string[]> {
  const rows = [...new Set(input.gameIds)].map((g) => ({ id: newId(), g }));
  if (!rows.length) return [];
  const statements: SqlStatement[] = [];
  for (let i = 0; i < rows.length; i += VOID_CHUNK) {
    statements.push(
      db
        .prepare(
          `INSERT INTO game_void_requests (id, space_id, game_id, requested_by, requester_role, needs, reason, status, created_at)
           SELECT json_extract(j.value, '$.id'), ?2, json_extract(j.value, '$.g'), ?3, ?4, ?5, ?6, 'pending', ?7
           FROM json_each(?1) AS j
           WHERE EXISTS (SELECT 1 FROM games g WHERE g.id = json_extract(j.value, '$.g') AND g.space_id = ?2 AND g.voided_at IS NULL)
             AND ${live(2)} AND ${authority(2, 3, 8, [input.role])}
           ON CONFLICT DO NOTHING`,
        )
        .bind(JSON.stringify(rows.slice(i, i + VOID_CHUNK)), input.spaceId, input.actor.userId, input.role, input.needs, input.reason, input.now, sm(input.actor)),
    );
  }
  await db.batch(statements);
  const made: string[] = [];
  for (let i = 0; i < rows.length; i += VOID_CHUNK) {
    const { results } = await db
      .prepare('SELECT game_id FROM game_void_requests WHERE id IN (SELECT json_extract(j.value, \'$.id\') FROM json_each(?1) AS j)')
      .bind(JSON.stringify(rows.slice(i, i + VOID_CHUNK)))
      .all<{ game_id: string }>();
    made.push(...results.map((r) => r.game_id));
  }
  return made;
}

/** The take-back waiting for a game, if any. */
export async function openVoidRequest(db: SqlDatabase, spaceId: string, gameId: string): Promise<VoidRequestRow | null> {
  return db
    .prepare(`SELECT ${REQUEST_COLUMNS} FROM game_void_requests r WHERE r.space_id = ?1 AND r.game_id = ?2 AND r.status = 'pending'`)
    .bind(spaceId, gameId)
    .first<VoidRequestRow>();
}

/** One of a Club's take-back requests by its id (any status). */
export async function findVoidRequest(db: SqlDatabase, spaceId: string, requestId: string): Promise<VoidRequestRow | null> {
  return db.prepare(`SELECT ${REQUEST_COLUMNS} FROM game_void_requests r WHERE r.id = ?1 AND r.space_id = ?2`).bind(requestId, spaceId).first<VoidRequestRow>();
}

/** A Club's take-backs waiting, oldest first - those needing one of `needs` (a manager sees the game starters'; the owner, all). */
export async function openVoidRequests(db: SqlDatabase, spaceId: string, needs: ReadonlyArray<'manager' | 'owner'>): Promise<VoidRequestRow[]> {
  const { results } = await db
    .prepare(
      `SELECT ${REQUEST_COLUMNS} FROM game_void_requests r
       WHERE r.space_id = ?1 AND r.status = 'pending' AND r.needs IN (SELECT j.value FROM json_each(?2) AS j)
       ORDER BY r.created_at, r.id LIMIT 200`,
    )
    .bind(spaceId, JSON.stringify(needs))
    .all<VoidRequestRow>();
  return results;
}

/** Keep it: a waiting take-back turned down by someone holding one of `roles` (checked here). False when not allowed or not waiting. */
export async function declineVoidRequest(db: SqlDatabase, input: { spaceId: string; requestId: string; actor: Actor; roles: readonly SpaceRole[]; now: number }): Promise<boolean> {
  const r = await db
    .prepare(
      `UPDATE game_void_requests SET status = 'declined', decided_by = ?3, decided_at = ?4
       WHERE id = ?2 AND space_id = ?1 AND status = 'pending' AND ${live(1)} AND ${authority(1, 3, 5, input.roles)}`,
    )
    .bind(input.spaceId, input.requestId, input.actor.userId, input.now, sm(input.actor))
    .run();
  return changes(r) >= 1;
}

// ---- "Changes to my record" (finding D4) ----

export interface RecordChangeRow {
  id: number;
  kind: 'voided' | 'restored';
  created_at: number;
  role: string | null;
  reason: string | null;
  game_id: string;
  played_at: number;
  space_id: string;
  club_name: string;
  serial: number | null;
  actor_user_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
}

/** A player's lines since `since` (theirs, and those of players merged into them), newest first, in live Clubs. */
export async function recordChanges(db: SqlDatabase, playerId: string, since: number, limit: number): Promise<RecordChangeRow[]> {
  const { results } = await db
    .prepare(
      `SELECT rc.id, rc.kind, rc.created_at, rc.role, rc.reason, rc.game_id, g.played_at, rc.space_id, s.name AS club_name, s.serial,
         rc.actor_user_id, u.name AS actor_name, u.email AS actor_email
       FROM record_changes rc JOIN games g ON g.id = rc.game_id JOIN spaces s ON s.id = rc.space_id AND s.deleted_at IS NULL
       LEFT JOIN users u ON u.id = rc.actor_user_id
       WHERE (rc.player_id = ?1 OR rc.player_id IN (SELECT m.id FROM players m WHERE m.merged_into = ?1)) AND rc.created_at >= ?2
       ORDER BY rc.created_at DESC, rc.id DESC LIMIT ?3`,
    )
    .bind(playerId, since, limit)
    .all<RecordChangeRow>();
  return results;
}

/** What a take-back or a put-back left on a game, per (game, kind, time) - the Activity's words for game_voided / game_restored. */
export async function gameChanges(db: SqlDatabase, gameIds: string[]): Promise<Array<{ game_id: string; kind: string; created_at: number; role: string | null; reason: string | null }>> {
  if (!gameIds.length) return [];
  const { results } = await db
    .prepare(
      `SELECT game_id, kind, created_at, MIN(role) AS role, MIN(reason) AS reason FROM record_changes
       WHERE game_id IN (SELECT j.value FROM json_each(?1) AS j) GROUP BY game_id, kind, created_at ORDER BY created_at`,
    )
    .bind(JSON.stringify(gameIds))
    .all<{ game_id: string; kind: string; created_at: number; role: string | null; reason: string | null }>();
  return results;
}

/** Take-back requests about these games (every status) - the Activity's words for a request asked, allowed, turned down. */
export async function voidRequestsOf(db: SqlDatabase, gameIds: string[]): Promise<VoidRequestRow[]> {
  if (!gameIds.length) return [];
  const { results } = await db
    .prepare(`SELECT ${REQUEST_COLUMNS} FROM game_void_requests r WHERE r.game_id IN (SELECT j.value FROM json_each(?1) AS j) ORDER BY r.created_at`)
    .bind(JSON.stringify(gameIds))
    .all<VoidRequestRow>();
  return results;
}

/** Games by id, in whatever Club (the Activity's enricher: each event's own Club is already the reader's). */
export async function gamesByIds(db: SqlDatabase, gameIds: string[]): Promise<GameRow[]> {
  const out: GameRow[] = [];
  for (let i = 0; i < gameIds.length; i += 500) {
    const { results } = await db.prepare(`SELECT ${GAME_COLUMNS} FROM games g WHERE g.id IN (SELECT j.value FROM json_each(?1) AS j)`).bind(JSON.stringify(gameIds.slice(i, i + 500))).all<GameRow>();
    out.push(...results);
  }
  return out;
}

/**
 * Accounts as a Club's pages name them (who recorded a game, who took it back): their name, else the part of their
 * email before the @ - never the whole address.
 */
export async function userNames(db: SqlDatabase, ids: Array<string | null>): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((x): x is string => typeof x === 'string'))];
  const out = new Map<string, string>();
  for (let i = 0; i < wanted.length; i += 500) {
    const { results } = await db
      .prepare('SELECT id, name, email FROM users WHERE id IN (SELECT j.value FROM json_each(?1) AS j)')
      .bind(JSON.stringify(wanted.slice(i, i + 500)))
      .all<{ id: string; name: string | null; email: string }>();
    for (const r of results) out.set(r.id, shortName(r.name, r.email));
  }
  return out;
}

export function shortName(name: string | null, email: string | null): string {
  if (name && name.trim()) return name;
  const at = (email ?? '').indexOf('@');
  return at > 0 ? (email ?? '').slice(0, at) : '';
}

/**
 * The games picked by `pick` (a SELECT of game ids, bound with `values`) stop counting: their players are dirty from
 * each one's first such game, their moves are cleared, and the ratings epoch moves on. (For voiding, and a Club's
 * deletion; `pick` runs after the statement that changed the games, in the same batch.)
 */
export function uncountStatements(db: SqlDatabase, pick: string, values: Array<string | number>): SqlStatement[] {
  return [
    db
      .prepare(
        `INSERT INTO rating_dirty (player_id, played_at, ord)
         SELECT player_id, played_at, ord FROM (
           SELECT gp.player_id, gp.played_at, gp.ord,
             ROW_NUMBER() OVER (PARTITION BY gp.player_id ORDER BY gp.played_at, gp.ord) AS rn
           FROM game_players gp WHERE gp.game_id IN (${pick}) AND gp.counted = 1)
         WHERE rn = 1
         ON CONFLICT (player_id) DO UPDATE SET played_at = excluded.played_at, ord = excluded.ord
           WHERE (excluded.played_at, excluded.ord) < (rating_dirty.played_at, rating_dirty.ord)`,
      )
      .bind(...values),
    db
      .prepare(
        `UPDATE game_players SET counted = 0, rating_before = NULL, rating_after = NULL, games_before = NULL, delta = NULL
         WHERE game_id IN (${pick})`,
      )
      .bind(...values),
    bumpRatingsEpoch(db),
  ];
}

/**
 * A Club deleted (counted 0) or restored (1): its games stop counting at once, or count again (their moves worked
 * out afresh) - a deleted Club doesn't weigh on anyone's rating while it waits for its purge, and a manager's
 * made-up games stop counting the moment their Club is deleted. To run in the same batch as the deletion or
 * restoration, after it; `cond` (SQL: ?1 is the Club's id, ?2... `condValues`) must be true only if that happened.
 */
export function clubCountedStatements(db: SqlDatabase, spaceId: string, counted: 0 | 1, cond: string, condValues: Array<string | number>): SqlStatement[] {
  if (counted === 0) {
    const pick = `SELECT g.id FROM games g WHERE g.space_id = ?1 AND g.counted = 1 AND ${cond}`;
    return [
      ...uncountStatements(db, pick, [spaceId, ...condValues]),
      db.prepare(`UPDATE games SET counted = 0 WHERE space_id = ?1 AND counted = 1 AND ${cond}`).bind(spaceId, ...condValues),
    ];
  }
  return [
    db.prepare(`UPDATE games SET counted = 1 WHERE space_id = ?1 AND counted = 0 AND voided_at IS NULL AND held IS NULL AND ${cond}`).bind(spaceId, ...condValues),
    db
      .prepare(
        `UPDATE game_players SET counted = 1, rating_before = NULL, rating_after = NULL, games_before = NULL, delta = NULL
         WHERE counted = 0 AND game_id IN (SELECT g.id FROM games g WHERE g.space_id = ?1 AND g.counted = 1) AND ${cond}`,
      )
      .bind(spaceId, ...condValues),
    bumpRatingsEpoch(db),
  ];
}

// ---- 🛡 what counts (2026-12-09: made-up Clubs kept out of the ratings - migration 0009) ----------

/**
 * SQL true when the game `g` counts for ratings: not taken back; its Club live and its ratings counted (not ⏳ waiting
 * for a super manager's approval, not 🚫 left out); nobody in it in the players' 🪦 Graveyard; nobody in it whose place
 * on that Club's roster ⏳ waited for approval (or was declined) when it was recorded - a Club that pulled in a player
 * of another Club can't move her rating until she (or that Club's owner) says yes (2026-12-09, migration 0012; a game
 * recorded then is stored uncounted by the migration's trigger, and counts once she accepts); not ⏳ held for the
 * Club's owner (late, a burst, a backup - migration 0011).
 */
export function gameCountsSql(g: string): string {
  return `(${g}.voided_at IS NULL
    AND ${g}.held IS NULL
    AND EXISTS (SELECT 1 FROM spaces gcs WHERE gcs.id = ${g}.space_id AND gcs.deleted_at IS NULL AND gcs.ratings_mode = 'counted')
    AND NOT EXISTS (SELECT 1 FROM game_players gcx JOIN player_graveyard gcg ON gcg.player_id = gcx.player_id WHERE gcx.game_id = ${g}.id)
    AND NOT EXISTS (SELECT 1 FROM game_players gcw JOIN club_players gcr ON gcr.space_id = ${g}.space_id AND gcr.player_id = gcw.player_id
      WHERE gcw.game_id = ${g}.id AND gcr.pending_since IS NOT NULL AND gcr.pending_since <= ${g}.recorded_at))`;
}

/**
 * ...shown on a Club's Leaderboard and in its sessions: not taken back, not ⏳ held for the owner, nobody in it in the
 * 🪦 Graveyard (a ⏳ or 🚫 Club's own Leaderboard still works).
 */
export function gameShownSql(g: string): string {
  return `(${g}.voided_at IS NULL
    AND ${g}.held IS NULL
    AND NOT EXISTS (SELECT 1 FROM game_players gsx JOIN player_graveyard gsg ON gsg.player_id = gsx.player_id WHERE gsx.game_id = ${g}.id))`;
}

/**
 * Every game in `scope` (SQL over `g`, bound from `values`) set to what gameCountsSql says: one counted that shouldn't
 * be stops counting (its players dirty from there, their moves cleared - uncountStatements); one that should and isn't
 * counts again (its moves worked out afresh by settleRatings). After the change that called for it, in the same batch.
 */
export function recountStatements(db: SqlDatabase, scope: string, values: Array<string | number>): SqlStatement[] {
  const off = `SELECT g.id FROM games g WHERE ${scope} AND g.counted = 1 AND NOT ${gameCountsSql('g')}`;
  const on = `SELECT g.id FROM games g WHERE ${scope} AND g.counted = 0 AND ${gameCountsSql('g')}`;
  return [
    // (those going off: their players dirty and moves cleared while the games still say counted - then the games)
    ...uncountStatements(db, off, values),
    db.prepare(`UPDATE games SET counted = 0 WHERE id IN (${off})`).bind(...values),
    db.prepare(`UPDATE games SET counted = 1 WHERE id IN (${on})`).bind(...values),
    db
      .prepare(
        `UPDATE game_players SET counted = 1, rating_before = NULL, rating_after = NULL, games_before = NULL, delta = NULL
         WHERE counted = 0 AND game_id IN (SELECT g.id FROM games g WHERE ${scope} AND g.counted = 1)`,
      )
      .bind(...values),
    bumpRatingsEpoch(db),
  ];
}

/** The scope of a Club's games (recountStatements): ?1 is its id. */
export const CLUB_SCOPE = 'g.space_id = ?1';
/** The scope of some players' games, anywhere (recountStatements): ?1 is a JSON array of their ids. */
export const PLAYERS_SCOPE = 'g.id IN (SELECT gpx.game_id FROM game_players gpx WHERE gpx.player_id IN (SELECT j.value FROM json_each(?1) AS j))';

// ---- 🪦 the players' Graveyard ------------------------------------------------------------------

export interface ClubPlayerImpactRow {
  player_id: string;
  name: string;
  active: number;
  has_account: number;
  has_contact: number;
  games_here: number;
  games_elsewhere: number;
  other_clubs: string | null;
  in_graveyard: number;
}

/**
 * A Club's players as a super manager deleting it sees them: each one's games there and in other live Clubs, those
 * Clubs' names (JSON [[id, name], ...]), an account, contact details - to tell the players only there from the others.
 */
export async function clubPlayersImpact(db: SqlDatabase, spaceId: string): Promise<ClubPlayerImpactRow[]> {
  const { results } = await db
    .prepare(
      `SELECT cp.player_id, cp.name, cp.active,
         (p.user_id IS NOT NULL) AS has_account,
         (p.email_norm IS NOT NULL OR p.phone_norm IS NOT NULL) AS has_contact,
         (SELECT COUNT(*) FROM game_players gp JOIN games g ON g.id = gp.game_id WHERE gp.player_id = cp.player_id AND g.space_id = ?1 AND g.voided_at IS NULL) AS games_here,
         (SELECT COUNT(*) FROM game_players gp JOIN games g ON g.id = gp.game_id JOIN spaces os ON os.id = g.space_id AND os.deleted_at IS NULL
           WHERE gp.player_id = cp.player_id AND g.space_id <> ?1 AND g.voided_at IS NULL) AS games_elsewhere,
         (SELECT json_group_array(json_array(os.id, os.name)) FROM club_players ocp JOIN spaces os ON os.id = ocp.space_id AND os.deleted_at IS NULL
           WHERE ocp.player_id = cp.player_id AND ocp.space_id <> ?1) AS other_clubs,
         EXISTS (SELECT 1 FROM player_graveyard pg WHERE pg.player_id = cp.player_id) AS in_graveyard
       FROM club_players cp JOIN players p ON p.id = cp.player_id
       WHERE cp.space_id = ?1
       ORDER BY cp.name_key, cp.player_id`,
    )
    .bind(spaceId)
    .all<ClubPlayerImpactRow>();
  return results;
}

/**
 * Sends players of the Club `spaceId` (being deleted) to the 🪦 Graveyard: each taken off the live Clubs' rosters they
 * were on (kept, to put back on a restore), every game they played stops counting, anywhere. Players already there,
 * or not on that Club's roster, are left alone. Statements for one batch, after the Club's deletion.
 */
export function graveyardStatements(
  db: SqlDatabase,
  input: { spaceId: string; playerIds: string[]; reason: string | null; actorId: string; now: number },
): SqlStatement[] {
  const ids = JSON.stringify(input.playerIds);
  return [
    db
      .prepare(
        `INSERT INTO player_graveyard (player_id, space_id, reason, rosters, deleted_by, deleted_at)
         SELECT j.value, ?2, ?3,
           (SELECT json_group_array(ocp.space_id) FROM club_players ocp JOIN spaces os ON os.id = ocp.space_id AND os.deleted_at IS NULL
             WHERE ocp.player_id = j.value AND ocp.space_id <> ?2 AND ocp.active = 1),
           ?4, ?5
         FROM json_each(?1) AS j
         WHERE EXISTS (SELECT 1 FROM club_players cp WHERE cp.space_id = ?2 AND cp.player_id = j.value)
         ON CONFLICT (player_id) DO NOTHING`,
      )
      .bind(ids, input.spaceId, input.reason, input.actorId, input.now),
    db
      .prepare(
        `UPDATE club_players SET active = 0, updated_at = ?3
         WHERE active = 1 AND space_id <> ?2
           AND player_id IN (SELECT pg.player_id FROM player_graveyard pg WHERE pg.space_id = ?2 AND pg.deleted_at = ?3 AND pg.player_id IN (SELECT j.value FROM json_each(?1) AS j))`,
      )
      .bind(ids, input.spaceId, input.now),
    ...recountStatements(db, PLAYERS_SCOPE, [ids]),
  ];
}

/** The 🪦 Graveyard's players a Club's deletion sent there (its restore brings them back). */
export async function graveyardOfClub(db: SqlDatabase, spaceId: string): Promise<Array<{ player_id: string; name: string; rosters: string; deleted_at: number }>> {
  const { results } = await db
    .prepare(
      `SELECT pg.player_id, COALESCE((SELECT cp.name FROM club_players cp WHERE cp.space_id = pg.space_id AND cp.player_id = pg.player_id), p.display_name) AS name,
         pg.rosters, pg.deleted_at
       FROM player_graveyard pg JOIN players p ON p.id = pg.player_id WHERE pg.space_id = ?1 ORDER BY name COLLATE NOCASE`,
    )
    .bind(spaceId)
    .all<{ player_id: string; name: string; rosters: string; deleted_at: number }>();
  return results;
}

/** Brings a Club's 🪦 Graveyard players back: on the rosters they were taken off, out of the Graveyard, their games counted again. */
export async function restoreGraveyardOfClub(db: SqlDatabase, spaceId: string, now: number): Promise<number> {
  const rows = await graveyardOfClub(db, spaceId);
  if (!rows.length) return 0;
  const ids = JSON.stringify(rows.map((r) => r.player_id));
  await db.batch([
    db
      .prepare(
        `UPDATE club_players SET active = 1, updated_at = ?2
         WHERE active = 0 AND EXISTS (SELECT 1 FROM player_graveyard pg, json_each(pg.rosters) AS r
           WHERE pg.space_id = ?1 AND pg.player_id = club_players.player_id AND r.value = club_players.space_id)`,
      )
      .bind(spaceId, now),
    db.prepare('DELETE FROM player_graveyard WHERE space_id = ?1').bind(spaceId),
    ...recountStatements(db, PLAYERS_SCOPE, [ids]),
  ]);
  return rows.length;
}

/**
 * 🪦 Graveyard players nothing holds any more (their Club purged: no roster, no game, no import, no merge) removed for
 * good; the others stay in the Graveyard, hidden. One by one: a reference this doesn't know of keeps that one. (A
 * merge's journal and aliases go with the player - migration 0010, ON DELETE CASCADE - and never keep one here.)
 */
export async function purgeGraveyardOrphans(db: SqlDatabase): Promise<number> {
  const { results } = await db
    .prepare(
      `SELECT pg.player_id FROM player_graveyard pg
       WHERE NOT EXISTS (SELECT 1 FROM club_players cp WHERE cp.player_id = pg.player_id)
         AND NOT EXISTS (SELECT 1 FROM game_players gp WHERE gp.player_id = pg.player_id)
         AND NOT EXISTS (SELECT 1 FROM players m WHERE m.merged_into = pg.player_id)
       LIMIT 200`,
    )
    .all<{ player_id: string }>();
  let gone = 0;
  for (const r of results) {
    try {
      const d = await db.prepare('DELETE FROM players WHERE id = ?1').bind(r.player_id).run();
      gone += d.meta.changes >= 1 ? 1 : 0;
    } catch {
      // (still held somewhere - an import's choice: it stays in the Graveyard)
    }
  }
  return gone;
}

// ---- 🚩 Clubs that look made up ----------------------------------------------------------------

export interface ClubSignalsRow {
  space_id: string;
  roster: number;
  bare: number;
  max_rate: number;
  top_wins: number;
  games: number;
  shared: number;
  live_clubs: number;
}

/** 🚩 'burst': above this many games in one hour per table playing (25 racks an hour is a normal Winner Stays table). */
export const BURST_PER_TABLE_HOUR = 40;

/**
 * What 🚩 flags a Club on 🌐 All Clubs: its roster, the players with no account and no contact details, the most games
 * in one hour per table playing then, the most games won by one player, its games, its players who play in another
 * live Club, and how many live Clubs there are.
 * (2026-12-09, the signed-in night test: "Base 'burst' on games per table-hour (25 racks an hour is normal for Winner
 * Stays)" - each hour's games divided by the tables playing that hour, a table being an account that recorded games
 * then (each board records as someone), at least one.)
 */
export async function clubSignals(db: SqlDatabase, spaceIds: string[]): Promise<ClubSignalsRow[]> {
  if (!spaceIds.length) return [];
  const { results } = await db
    .prepare(
      `SELECT s.id AS space_id,
         (SELECT COUNT(*) FROM club_players cp WHERE cp.space_id = s.id) AS roster,
         (SELECT COUNT(*) FROM club_players cp JOIN players p ON p.id = cp.player_id
           WHERE cp.space_id = s.id AND p.user_id IS NULL AND p.email_norm IS NULL AND p.phone_norm IS NULL) AS bare,
         COALESCE((SELECT MAX(n * 1.0 / t) FROM (SELECT COUNT(*) AS n, MAX(1, COUNT(DISTINCT g.recorded_by)) AS t FROM games g
           WHERE g.space_id = s.id AND g.voided_at IS NULL GROUP BY g.played_at / 3600000)), 0) AS max_rate,
         COALESCE((SELECT MAX(n) FROM (SELECT COUNT(*) AS n FROM game_players gp JOIN games g ON g.id = gp.game_id
           WHERE g.space_id = s.id AND g.voided_at IS NULL AND gp.won = 1 GROUP BY gp.player_id)), 0) AS top_wins,
         (SELECT COUNT(*) FROM games g WHERE g.space_id = s.id AND g.voided_at IS NULL) AS games,
         (SELECT COUNT(DISTINCT cp.player_id) FROM club_players cp JOIN club_players ocp ON ocp.player_id = cp.player_id AND ocp.space_id <> cp.space_id
           JOIN spaces os ON os.id = ocp.space_id AND os.deleted_at IS NULL WHERE cp.space_id = s.id) AS shared,
         (SELECT COUNT(*) FROM spaces ls WHERE ls.deleted_at IS NULL) AS live_clubs
       FROM spaces s WHERE s.id IN (SELECT j.value FROM json_each(?1) AS j)`,
    )
    .bind(JSON.stringify(spaceIds))
    .all<ClubSignalsRow>();
  return results;
}

/**
 * The 🚩 flags from a Club's signals (clubSignals) and its age - the Club's own; the ones that point at a person, and
 * each flag's details, are src/club-flags.ts's.
 */
export function clubFlags(sig: ClubSignalsRow, createdAt: number, now: number): string[] {
  const flags: string[] = [];
  if (sig.roster >= 4 && sig.bare / sig.roster >= 0.8) flags.push('no_contacts');
  if (sig.max_rate > BURST_PER_TABLE_HOUR) flags.push('burst');
  if (sig.games >= 15 && sig.top_wins / sig.games >= 0.85) flags.push('one_winner');
  // (not while there are fewer than 3 live Clubs: with one or two, nobody can play "anywhere else" - 2026-12-09, the
  // signed-in night test)
  if (sig.live_clubs >= 3 && sig.roster >= 4 && sig.shared === 0) flags.push('isolated');
  if (now - createdAt < 7 * 86_400_000 && sig.games >= 30) flags.push('new_busy');
  return flags;
}

// ---- the Leaderboard -------------------------------------------------------------------------

/** js/app.js LEADERBOARD_BALLS_LEFT_MAX_BY_GAME_TYPE: a win's balls left as a share of the game's rack. */
const BALLS_LEFT_MAX: Readonly<Record<string, number>> = {
  onepocket: 15,
  '8ball': 7,
  '8ballrotation': 7,
  '8ballpunishment': 7,
  '8ballreversed': 7,
  straight: 7,
  '15ballrotation': 7,
  '9ball38': 7,
  custom: 7,
};
const BALLS_LEFT_MAX_SQL = `CASE g.game_type ${Object.entries(BALLS_LEFT_MAX)
  .map(([t, n]) => `WHEN '${t.replace(/[^a-z0-9]/g, '')}' THEN ${n}`)
  .join(' ')} END`;

export interface LeaderboardRow {
  player_id: string;
  games: number;
  wins: number;
  races_won: number;
  skunk_wins: number;
  dominance: number | null;
  last_played: number;
}

/** A Club's Leaderboard: its own counted games in [from, to), per player (decision 3) - or several Clubs' (🏛 Every Club). */
export async function leaderboardRows(db: SqlDatabase, spaceIds: string[], from: number, to: number): Promise<LeaderboardRow[]> {
  const { results } = await db
    .prepare(
      `SELECT gp.player_id, COUNT(*) AS games, SUM(gp.won) AS wins,
         SUM(gp.won = 1 AND g.won_race = 1) AS races_won,
         SUM(gp.won = 1 AND g.skunk = 1) AS skunk_wins,
         AVG(CASE WHEN gp.won = 1 AND g.balls_left IS NOT NULL AND ${BALLS_LEFT_MAX_SQL} IS NOT NULL
                  THEN min(1.0, g.balls_left * 1.0 / ${BALLS_LEFT_MAX_SQL}) END) AS dominance,
         MAX(g.played_at) AS last_played
       FROM games g JOIN game_players gp ON gp.game_id = g.id
       WHERE g.space_id IN (SELECT j.value FROM json_each(?1) AS j) AND ${gameShownSql('g')} AND g.played_at >= ?2 AND g.played_at < ?3
       GROUP BY gp.player_id`,
    )
    .bind(JSON.stringify(spaceIds), from, to)
    .all<LeaderboardRow>();
  return results;
}

/** Every player's games in the Club (or Clubs) in [from, to) - newest first, at most `limit` games - as the methods read them. */
export async function clubGamesWithPlayers(
  db: SqlDatabase,
  spaceIds: string[],
  from: number,
  to: number,
  limit: number,
): Promise<Array<{ id: string; played_at: number; players: Array<{ player_id: string; won: number; name: string }> }>> {
  const { results: games } = await db
    .prepare(
      `SELECT g.id, g.played_at FROM games g WHERE g.space_id IN (SELECT j.value FROM json_each(?1) AS j) AND ${gameShownSql('g')}
         AND g.played_at >= ?2 AND g.played_at < ?3
       ORDER BY g.played_at DESC, g.ord DESC LIMIT ?4`,
    )
    .bind(JSON.stringify(spaceIds), from, to, limit)
    .all<{ id: string; played_at: number }>();
  const players = await playersOfGames(db, games.map((g) => g.id));
  return games.map((g) => ({ id: g.id, played_at: g.played_at, players: (players.get(g.id) ?? []).map((p) => ({ player_id: p.player_id, won: p.won, name: p.name })) }));
}

export async function ratingsOf(db: SqlDatabase, ids: string[]): Promise<Map<string, { rating: number; games: number }>> {
  const out = new Map<string, { rating: number; games: number }>();
  for (let i = 0; i < ids.length; i += 500) {
    const { results } = await db
      .prepare('SELECT player_id, rating, games FROM player_ratings WHERE player_id IN (SELECT j.value FROM json_each(?1) AS j)')
      .bind(JSON.stringify(ids.slice(i, i + 500)))
      .all<{ player_id: string; rating: number; games: number }>();
    for (const r of results) out.set(r.player_id, { rating: r.rating, games: r.games });
  }
  return out;
}

export const ONBOARDED_GAMES = PROVISIONAL_GAMES;

// ---- a player's history ----------------------------------------------------------------------

/**
 * What of a player's history this user sees (decision 4, narrowed by the security review of 2026-12-07 - the owner
 * can widen it again): everything only for the player themselves (the account linked to them) and super managers.
 * Anyone else - a Club's owner and managers included - sees only the games of the live Clubs they are a member of
 * (any role) where the player is or was on the roster: never another Club's games, name or serial. (It was "every
 * Club" for the managers of any of the player's Clubs: anyone who made a free Club and knew a person's email and
 * phone could add them - the automatic match - and so read their whole history everywhere.) null: nothing at all
 * (the route answers 404, as for an unknown player).
 */
export async function historyScope(db: SqlDatabase, actor: Actor, player: PlayerRow): Promise<'all' | string[] | null> {
  if (actor.siteManager || player.user_id === actor.userId) return 'all';
  const { results } = await db
    .prepare(
      `SELECT cp.space_id FROM club_players cp
       JOIN space_members m ON m.space_id = cp.space_id AND m.user_id = ?2
       JOIN spaces s ON s.id = cp.space_id AND s.deleted_at IS NULL
       WHERE cp.player_id = ?1 AND cp.pending_since IS NULL ORDER BY cp.added_at, cp.space_id`,
    )
    .bind(player.id, actor.userId)
    .all<{ space_id: string }>();
  return results.length ? results.map((r) => r.space_id) : null;
}

export interface HistoryRow {
  id: string;
  space_id: string;
  club_name: string;
  serial: number | null;
  session_id: string | null;
  session_label: string | null;
  session_kind: string | null;
  session_day: string | null;
  played_at: number;
  ord: number;
  game_type: string | null;
  game_label: string | null;
  unit: string | null;
  target: number | null;
  is_team: number;
  rotating: number;
  won_race: number;
  race_id: string | null;
  race_target: number | null;
  skunk: number;
  balls_left: number | null;
  duration_ms: number | null;
  won: number;
  rating_before: number | null;
  rating_after: number | null;
  delta: number | null;
}

/** A player's counted games across Clubs (or only `scope`'s), newest first, keyset-paged by (played_at, ord). */
export async function playerHistory(
  db: SqlDatabase,
  input: { playerId: string; scope: 'all' | string[]; after: [number, number] | null; limit: number; withPlayer?: string | null },
): Promise<HistoryRow[]> {
  const [at, ord] = input.after ?? [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER];
  const { results } = await db
    .prepare(
      `SELECT g.id, g.space_id, s.name AS club_name, s.serial, g.session_id, cs.label AS session_label, cs.kind AS session_kind,
         cs.day AS session_day, g.played_at, g.ord, g.game_type, g.game_label, g.unit, g.target, g.is_team, g.rotating,
         g.won_race, g.race_id, g.race_target, g.skunk, g.balls_left, g.duration_ms,
         me.won, me.rating_before, me.rating_after, me.delta
       FROM game_players me JOIN games g ON g.id = me.game_id JOIN spaces s ON s.id = g.space_id
       LEFT JOIN club_sessions cs ON cs.id = g.session_id
       WHERE me.player_id = ?1 AND me.counted = 1 AND s.deleted_at IS NULL
         AND (?2 = 1 OR g.space_id IN (SELECT j.value FROM json_each(?3) AS j))
         AND (me.played_at < ?4 OR (me.played_at = ?4 AND me.ord < ?5))
         AND (?7 IS NULL OR EXISTS (SELECT 1 FROM game_players o WHERE o.game_id = me.game_id AND o.player_id = ?7))
       ORDER BY me.played_at DESC, me.ord DESC LIMIT ?6`,
    )
    .bind(
      input.playerId,
      input.scope === 'all' ? 1 : 0,
      JSON.stringify(input.scope === 'all' ? [] : input.scope),
      at,
      ord,
      input.limit,
      input.withPlayer ?? null,
    )
    .all<HistoryRow>();
  return results;
}

/** Head-to-head totals of two players over the games `scope` lets the caller see of the first. */
export async function headToHeadTotals(
  db: SqlDatabase,
  a: string,
  b: string,
  scope: 'all' | string[],
): Promise<{ against: number; a_wins: number; b_wins: number; together: number; together_wins: number }> {
  const row = await db
    .prepare(
      `SELECT
         SUM(x.won <> y.won) AS against, SUM(x.won = 1 AND y.won = 0) AS a_wins, SUM(x.won = 0 AND y.won = 1) AS b_wins,
         SUM(x.won = y.won) AS together, SUM(x.won = 1 AND y.won = 1) AS together_wins
       FROM game_players x JOIN game_players y ON y.game_id = x.game_id AND y.player_id = ?2
       JOIN games g ON g.id = x.game_id JOIN spaces s ON s.id = g.space_id AND s.deleted_at IS NULL
       WHERE x.player_id = ?1 AND x.counted = 1 AND (?3 = 1 OR g.space_id IN (SELECT j.value FROM json_each(?4) AS j))`,
    )
    .bind(a, b, scope === 'all' ? 1 : 0, JSON.stringify(scope === 'all' ? [] : scope))
    .first<{ against: number | null; a_wins: number | null; b_wins: number | null; together: number | null; together_wins: number | null }>();
  return {
    against: row?.against ?? 0,
    a_wins: row?.a_wins ?? 0,
    b_wins: row?.b_wins ?? 0,
    together: row?.together ?? 0,
    together_wins: row?.together_wins ?? 0,
  };
}

// ---- merging two players ---------------------------------------------------------------------
// (2026-12-09, the signed-in night test: a manager, "Raf", merged the owner's player into his own and kept their wins;
// the Activity said "Raf merged two players into one", and nothing could put it back. Now only the owner of every Club
// involved, or a super manager, merges; never a linked player short of a super manager; each merge leaves a journal
// (player_merges, migration 0010) that ↺ Un-merge reads back for 30 days, and the merged player's old roster names stay
// as aliases for the scoreboards.)

export type MergeOutcome = 'merged' | 'played_together' | 'two_accounts' | 'gone';

/** How long a merge can be undone - and its journal kept (the nightly clean-up deletes older rows). */
export const MERGE_UNDO_MS = 30 * 24 * 60 * 60 * 1000;

/** Whether two players are in the same game (then they can't be one person). */
export async function playedTogether(db: SqlDatabase, a: string, b: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS x FROM game_players x JOIN game_players y ON y.game_id = x.game_id AND y.player_id = ?2 WHERE x.player_id = ?1 LIMIT 1')
    .bind(a, b)
    .first<{ x: number }>();
  return row !== null;
}

/**
 * SQL true when the player `p` (an SQL expression) is linked: to an account (players.user_id), or - by their name on one
 * of their Clubs' rosters - to a member's scoreboard name there (space_player_links, any case). Only a super manager
 * merges such a player (their history is someone's own).
 */
function linkedSql(p: string): string {
  return `(EXISTS (SELECT 1 FROM players lkp WHERE lkp.id = ${p} AND lkp.user_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM club_players lkc JOIN space_player_links lkl ON lkl.space_id = lkc.space_id AND lkl.player_name = lkc.name COLLATE NOCASE
               WHERE lkc.player_id = ${p}))`;
}

/**
 * SQL true when ?<me> owns every Club the players `players` (an SQL list) are on the roster of - a deleted one too.
 * (Places they hold only, as ownsAllClubsOf: a Club still ⏳ waiting for their Accept isn't one of theirs - heldPlace.)
 */
function ownsAllSql(players: string, me: number): string {
  return `NOT EXISTS (SELECT 1 FROM club_players oac WHERE oac.player_id IN (${players}) AND ${heldPlace('oac')}
    AND NOT EXISTS (SELECT 1 FROM space_members oam WHERE oam.space_id = oac.space_id AND oam.user_id = ?${me} AND oam.role = 'owner'))`;
}

/** Whether a player is linked to an account or to a member's scoreboard name (see linkedSql). */
export async function playerLinked(db: SqlDatabase, playerId: string): Promise<boolean> {
  const row = await db.prepare(`SELECT ${linkedSql('?1')} AS linked`).bind(playerId).first<{ linked: number }>();
  return row?.linked === 1;
}

/** The roster rows of `p` as the journal keeps them (JSON). */
function rosterRowsJson(p: string): string {
  // (with a place's ⏳ state - waiting for Accept, declined, left by the player herself: A6, migration 0012 - so an
  // un-merge gives it back as it was)
  return `(SELECT json_group_array(json_object('space', jcp.space_id, 'name', jcp.name, 'nameKey', jcp.name_key, 'active', jcp.active,
      'addedBy', jcp.added_by, 'addedAt', jcp.added_at, 'updatedAt', jcp.updated_at, 'pendingSince', jcp.pending_since, 'pendingBy', jcp.pending_by,
      'declinedAt', jcp.declined_at, 'leftAt', jcp.left_at)) FROM club_players jcp WHERE jcp.player_id = ${p})`;
}

/**
 * `from` is found to be `into` (the route checks who may): every game of theirs follows - their moves cleared, to
 * be worked out again by settleRatings from the first of either's games -, their places on rosters (one per Club:
 * into's name kept where both were; active if either was), the account link (if into had none), the contact details
 * into lacks; `from` stays as a pointer (merged_into) with its contact details cleared, its roster names as aliases.
 * One transaction, which first writes the journal (player_merges) of what it moves - refused as a whole ('gone') when
 * either was merged meanwhile or, short of a super manager, the actor no longer owns every Club of both or one of them
 * is linked now (the route checked; this checks again in the same statement).
 */
export async function mergePlayers(db: SqlDatabase, input: { from: string; into: string; actor: Actor; now: number }): Promise<{ outcome: MergeOutcome; id: string | null }> {
  const { from, into, actor, now } = input;
  const a = await findPlayer(db, from);
  const b = await findPlayer(db, into);
  if (!a || !b || a.merged_into || b.merged_into || a.id === b.id) return { outcome: 'gone', id: null };
  if (a.user_id && b.user_id && a.user_id !== b.user_id) return { outcome: 'two_accounts', id: null };
  if (await playedTogether(db, from, into)) return { outcome: 'played_together', id: null };
  const id = newId();
  const { results: rows } = await db
    .prepare('SELECT space_id, player_id, name, name_key, active, pending_since, pending_by, declined_at, left_at FROM club_players WHERE player_id IN (?1, ?2)')
    .bind(from, into)
    .all<{ space_id: string; player_id: string; name: string; name_key: string; active: number; pending_since: number | null; pending_by: string | null; declined_at: number | null; left_at: number | null }>();
  const statements: SqlStatement[] = [
    // the journal first, as everything stands the moment before (an un-merge puts it back); its merged_at NULL - the
    // whole merge refused - when either was merged meanwhile or the actor's right went
    db
      .prepare(
        `INSERT INTO player_merges (id, from_player_id, into_player_id, from_name, into_name, from_games, into_games, clubs, game_ids, mvp_game_ids,
           import_maps, from_rosters, into_rosters, from_user_id, from_email, from_phone, into_user_id, into_email, into_phone, merged_by, merged_at)
         SELECT ?1, f.id, k.id, f.display_name, k.display_name,
           (SELECT COUNT(*) FROM game_players gp WHERE gp.player_id = ?2 AND gp.counted = 1),
           (SELECT COUNT(*) FROM game_players gp WHERE gp.player_id = ?3 AND gp.counted = 1),
           (SELECT json_group_array(DISTINCT cp.space_id) FROM club_players cp WHERE cp.player_id IN (?2, ?3)),
           (SELECT json_group_array(gp.game_id) FROM game_players gp WHERE gp.player_id = ?2),
           (SELECT json_group_array(g.id) FROM games g WHERE g.mvp_player_id = ?2),
           (SELECT json_group_array(json_array(ip.import_id, ip.name_key)) FROM import_players ip WHERE ip.mapped_player_id = ?2),
           ${rosterRowsJson('?2')}, ${rosterRowsJson('?3')},
           f.user_id, f.email_norm, f.phone_norm, k.user_id, k.email_norm, k.phone_norm, ?4,
           CASE WHEN f.merged_into IS NULL AND k.merged_into IS NULL
             AND (?6 = 1 OR (${ownsAllSql('?2, ?3', 4)} AND NOT ${linkedSql('?2')} AND NOT ${linkedSql('?3')}))
           THEN ?5 END
         FROM (SELECT 1) AS one LEFT JOIN players f ON f.id = ?2 LEFT JOIN players k ON k.id = ?3`,
      )
      .bind(id, from, into, actor.userId, now, sm(actor)),
    // from's names on its rosters, kept as aliases for the scoreboards that still have them
    db
      .prepare(
        `INSERT INTO player_aliases (space_id, player_id, name, name_key, merge_id, merged_at)
         SELECT cp.space_id, cp.player_id, cp.name, cp.name_key, ?2, ?3 FROM club_players cp WHERE cp.player_id = ?1
         ON CONFLICT (space_id, player_id) DO UPDATE SET name = excluded.name, name_key = excluded.name_key, merge_id = excluded.merge_id, merged_at = excluded.merged_at`,
      )
      .bind(from, id, now),
  ];
  const bySpace = new Map<string, { from?: (typeof rows)[number]; into?: (typeof rows)[number] }>();
  for (const r of rows) {
    const e = bySpace.get(r.space_id) ?? {};
    if (r.player_id === from) e.from = r;
    else e.into = r;
    bySpace.set(r.space_id, e);
  }
  for (const [spaceId, e] of bySpace) {
    if (!e.from) continue;
    statements.push(db.prepare('DELETE FROM club_players WHERE space_id = ?1 AND player_id = ?2').bind(spaceId, from));
    if (!e.into) {
      statements.push(
        db
          .prepare(
            // (a place waiting for the player's Accept, declined or left stays so - A6: the merge mustn't accept it)
            `INSERT INTO club_players (space_id, player_id, name, name_key, active, added_by, added_at, updated_at, pending_since, pending_by, declined_at, left_at)
             SELECT ?1, ?2, ?3, ?4, ?5, NULL, ?6, ?6, ?7, (SELECT u.id FROM users u WHERE u.id = ?8), ?9, ?10`,
          )
          .bind(spaceId, into, e.from.name, e.from.name_key, e.from.active, now, e.from.pending_since, e.from.pending_by, e.from.declined_at, e.from.left_at),
      );
    } else if (e.from.active === 1 && e.into.active === 0) {
      // (from was the active one there: into takes its name, which just came free)
      statements.push(
        db
          .prepare('UPDATE club_players SET active = 1, name = ?3, name_key = ?4, updated_at = ?5, pending_since = ?6, pending_by = (SELECT u.id FROM users u WHERE u.id = ?7), declined_at = NULL, left_at = NULL WHERE space_id = ?1 AND player_id = ?2')
          .bind(spaceId, into, e.from.name, e.from.name_key, now, e.from.pending_since, e.from.pending_by),
      );
    }
  }
  statements.push(
    // every move of either player is worked out again (the one rating of one person)
    db
      .prepare(
        `UPDATE game_players SET rating_before = NULL, rating_after = NULL, games_before = NULL, delta = NULL
         WHERE player_id IN (?1, ?2) AND counted = 1`,
      )
      .bind(from, into),
    db.prepare('UPDATE game_players SET player_id = ?2 WHERE player_id = ?1').bind(from, into),
    db.prepare('UPDATE games SET mvp_player_id = ?2 WHERE mvp_player_id = ?1').bind(from, into),
    db.prepare('UPDATE import_players SET mapped_player_id = ?2 WHERE mapped_player_id = ?1').bind(from, into),
    db.prepare('DELETE FROM rating_dirty WHERE player_id = ?1').bind(from),
    db.prepare('DELETE FROM player_ratings WHERE player_id = ?1').bind(from),
    db
      .prepare(
        `UPDATE players SET merged_into = ?2, merged_at = ?3, updated_at = ?3, user_id = NULL, email_norm = NULL, phone_norm = NULL
         WHERE id = ?1 AND merged_into IS NULL`,
      )
      .bind(from, into, now),
    db
      .prepare(
        `UPDATE players SET updated_at = ?3,
           user_id = COALESCE(user_id, ?4), email_norm = COALESCE(email_norm, ?5), phone_norm = COALESCE(phone_norm, ?6)
         WHERE id = ?2 AND merged_into IS NULL`,
      )
      .bind(from, into, now, a.user_id, a.email_norm, a.phone_norm),
    refreshPlayerRatings(db, [into], now),
    bumpRatingsEpoch(db),
  );
  try {
    await db.batch(statements);
  } catch (err) {
    // (they ended up in one game a moment ago, or into's name was taken meanwhile)
    if (isUnique(err)) return { outcome: 'played_together', id: null };
    // (the journal's guard: one of them merged meanwhile, or the actor's right went)
    if (err instanceof Error && /NOT NULL constraint failed/i.test(err.message)) return { outcome: 'gone', id: null };
    throw err;
  }
  return { outcome: 'merged', id };
}

/** A merge as its journal keeps it (player_merges, migration 0010). */
export interface MergeRow {
  id: string;
  from_player_id: string;
  into_player_id: string;
  from_name: string;
  into_name: string;
  from_games: number;
  into_games: number;
  clubs: string;
  game_ids: string;
  mvp_game_ids: string;
  import_maps: string;
  from_rosters: string;
  into_rosters: string;
  from_user_id: string | null;
  from_email: string | null;
  from_phone: string | null;
  into_user_id: string | null;
  into_email: string | null;
  into_phone: string | null;
  merged_by: string | null;
  merged_at: number;
  undone_by: string | null;
  undone_at: number | null;
}

export async function findMerge(db: SqlDatabase, id: string): Promise<MergeRow | null> {
  return db.prepare('SELECT * FROM player_merges WHERE id = ?1').bind(id).first<MergeRow>();
}

export type UnmergeOutcome = 'undone' | 'changed';

/**
 * ↺ A merge undone (the route checks who may, and that it can still be): the games it moved go back to the old player -
 * games recorded on the kept player since stay theirs -, with the MVP marks and the staged imports' choices; the old
 * player's roster rows come back (inactive where an active player has their name now), and the kept player's go back to
 * what they were wherever they're still what the merge made them; the contact details and the account link the merge
 * copied go back while the kept player still has them (the old player's own others come back as they were). Their
 * aliases go; every move of both is worked out again. One transaction - refused as a whole ('changed') when it was
 * undone meanwhile, either player moved on or the kept player's details changed since they were read here, or the
 * actor's right went.
 */
export async function undoMerge(db: SqlDatabase, input: { merge: MergeRow; actor: Actor; now: number }): Promise<UnmergeOutcome> {
  const { merge: m, actor, now } = input;
  const from = m.from_player_id;
  const into = m.into_player_id;
  const kept = await findPlayer(db, into);
  const old = await findPlayer(db, from);
  if (!kept || !old || kept.merged_into !== null || old.merged_into !== into) return 'changed';
  // (a value the merge copied onto the kept player - they had none - goes back while they still have it; one they
  // changed since stays theirs, and the old player goes without; the old player's own others come back as they were.
  // The account link: only ever copied - the unique players_user index - so the kept player's is cleared first)
  const back = (fromValue: string | null, intoBefore: string | null, keptNow: string | null) =>
    fromValue !== null && intoBefore === null ? (keptNow === fromValue ? { kept: null, old: fromValue } : { kept: keptNow, old: null }) : { kept: keptNow, old: fromValue };
  const user = back(m.from_user_id, m.into_user_id, kept.user_id);
  const email = back(m.from_email, m.into_email, kept.email_norm);
  const phone = back(m.from_phone, m.into_phone, kept.phone_norm);
  const both = [from, into];
  const statements: SqlStatement[] = [
    // (the guards: merged_at NULL - everything refused - unless it's still undone by no one, the old player still points
    // at the kept one, who is no one else's now and has the details read above, and the actor may; then the epoch,
    // moved on only if that row is still there and now undone by this call)
    db
      .prepare(
        `UPDATE player_merges SET undone_at = ?2, undone_by = ?3,
           merged_at = CASE WHEN player_merges.undone_at IS NULL
             AND EXISTS (SELECT 1 FROM players uf WHERE uf.id = player_merges.from_player_id AND uf.merged_into = player_merges.into_player_id)
             AND EXISTS (SELECT 1 FROM players uk WHERE uk.id = player_merges.into_player_id AND uk.merged_into IS NULL
                         AND uk.user_id IS ?4 AND uk.email_norm IS ?5 AND uk.phone_norm IS ?6)
             AND (?7 = 1 OR ${ownsAllSql('player_merges.into_player_id', 3)})
           THEN player_merges.merged_at END
         WHERE id = ?1`,
      )
      .bind(m.id, now, actor.userId, kept.user_id, kept.email_norm, kept.phone_norm, sm(actor)),
    db
      .prepare(
        `UPDATE counters SET value = CASE WHEN EXISTS (SELECT 1 FROM player_merges WHERE id = ?1 AND undone_at = ?2 AND undone_by = ?3) THEN value + 1 END
         WHERE name = 'ratings_epoch'`,
      )
      .bind(m.id, now, actor.userId),
    // every move of both is worked out again, then the games the merge moved go back
    db
      .prepare(
        `UPDATE game_players SET rating_before = NULL, rating_after = NULL, games_before = NULL, delta = NULL
         WHERE player_id IN (?1, ?2) AND counted = 1`,
      )
      .bind(from, into),
    db.prepare('UPDATE game_players SET player_id = ?1 WHERE player_id = ?2 AND game_id IN (SELECT j.value FROM json_each(?3) AS j)').bind(from, into, m.game_ids),
    db.prepare('UPDATE games SET mvp_player_id = ?1 WHERE mvp_player_id = ?2 AND id IN (SELECT j.value FROM json_each(?3) AS j)').bind(from, into, m.mvp_game_ids),
    db
      .prepare(
        `UPDATE import_players SET mapped_player_id = ?1
         WHERE mapped_player_id = ?2 AND (import_id, name_key) IN (SELECT json_extract(j.value, '$[0]'), json_extract(j.value, '$[1]') FROM json_each(?3) AS j)`,
      )
      .bind(from, into, m.import_maps),
    // the kept player's rows the merge made (they weren't on that roster) and nobody changed since, with no game of
    // theirs there now: gone again
    db
      .prepare(
        `DELETE FROM club_players
         WHERE player_id = ?1 AND added_by IS NULL AND added_at = ?2 AND updated_at = ?2
           AND space_id IN (SELECT json_extract(r.value, '$.space') FROM json_each(?3) AS r)
           AND space_id NOT IN (SELECT json_extract(i.value, '$.space') FROM json_each(?4) AS i)
           AND NOT EXISTS (SELECT 1 FROM game_players gp JOIN games g ON g.id = gp.game_id WHERE gp.player_id = ?1 AND g.space_id = club_players.space_id)`,
      )
      .bind(into, m.merged_at, m.from_rosters, m.into_rosters),
    // ...and the ones it made active under the old player's name (the old player was the active one there): as they were
    db
      .prepare(
        `UPDATE club_players SET active = 0, name = json_extract(i.value, '$.name'), name_key = json_extract(i.value, '$.nameKey'), updated_at = ?4
         FROM json_each(?2) AS i, json_each(?3) AS r
         WHERE club_players.player_id = ?1 AND club_players.space_id = json_extract(i.value, '$.space')
           AND json_extract(r.value, '$.space') = json_extract(i.value, '$.space')
           AND json_extract(i.value, '$.active') = 0 AND json_extract(r.value, '$.active') = 1
           AND club_players.active = 1 AND club_players.updated_at = ?5 AND club_players.name_key = json_extract(r.value, '$.nameKey')`,
      )
      .bind(into, m.into_rosters, m.from_rosters, now, m.merged_at),
    // the old player back on their rosters (a Club purged since: not that one), inactive where an active player has
    // their name now
    db
      .prepare(
        `INSERT INTO club_players (space_id, player_id, name, name_key, active, added_by, added_at, updated_at, pending_since, pending_by, declined_at, left_at)
         SELECT json_extract(r.value, '$.space'), ?1, json_extract(r.value, '$.name'), json_extract(r.value, '$.nameKey'),
           CASE WHEN json_extract(r.value, '$.active') = 1 AND NOT EXISTS (SELECT 1 FROM club_players o
             WHERE o.space_id = json_extract(r.value, '$.space') AND o.name_key = json_extract(r.value, '$.nameKey') AND o.active = 1) THEN 1 ELSE 0 END,
           (SELECT u.id FROM users u WHERE u.id = json_extract(r.value, '$.addedBy')), json_extract(r.value, '$.addedAt'), ?3,
           json_extract(r.value, '$.pendingSince'), (SELECT u.id FROM users u WHERE u.id = json_extract(r.value, '$.pendingBy')),
           json_extract(r.value, '$.declinedAt'), json_extract(r.value, '$.leftAt')
         FROM json_each(?2) AS r
         WHERE EXISTS (SELECT 1 FROM spaces s WHERE s.id = json_extract(r.value, '$.space'))
         ON CONFLICT (space_id, player_id) DO NOTHING`,
      )
      .bind(from, m.from_rosters, now),
    db.prepare('DELETE FROM player_aliases WHERE player_id = ?1 AND merge_id = ?2').bind(from, m.id),
    // the details: the kept player's first (the account link's unique index), then the old player's, no longer merged
    db.prepare('UPDATE players SET user_id = ?2, email_norm = ?3, phone_norm = ?4, updated_at = ?5 WHERE id = ?1').bind(into, user.kept, email.kept, phone.kept, now),
    db
      .prepare(
        `UPDATE players SET merged_into = NULL, merged_at = NULL, user_id = ?3, email_norm = ?4, phone_norm = ?5, updated_at = ?6
         WHERE id = ?1 AND merged_into = ?2`,
      )
      .bind(from, into, user.old, email.old, phone.old, now),
    // (a game counts again, or stops, as the players now in it say - the kept player sent to the 🪦 Graveyard since)
    ...recountStatements(db, PLAYERS_SCOPE, [JSON.stringify(both)]),
    refreshPlayerRatings(db, both, now),
  ];
  try {
    await db.batch(statements);
  } catch (err) {
    if (err instanceof Error && /constraint failed/i.test(err.message)) return 'changed';
    throw err;
  }
  return 'undone';
}

/** For the answers: a game's time both ways. */
export function gameTimes(playedAt: number): { playedAt: number; ts: string } {
  return { playedAt, ts: msToTs(playedAt) };
}

// ---- 🌐 every Club together (super managers) --------------------------------------------------

export interface AdminPlayerRow {
  id: string;
  display_name: string;
  name_key: string;
  email_norm: string | null;
  phone_norm: string | null;
  user_id: string | null;
  rating: number | null;
  games: number | null;
  /** who added them first, and when (2026-12-09: 👥 Every player's "added by" and "added in the last 24 h") */
  created_at: number;
  added_by_name: string | null;
  added_by_email: string | null;
}

export interface AdminPlayerClubRow {
  player_id: string;
  space_id: string;
  space_name: string;
  serial: number | null;
  name: string;
  active: number;
}

/**
 * 🌐 Every Club's players together, for a super manager (2026-12-08, the owner: super admins "have access to all
 * teams, players and their info ... manage all clubs together"): each player on a live Club's roster once, by name.
 * `q` finds a name (theirs or a roster's), an email, a phone number's digits or a Club's name. A name by what it looks
 * like too (🔤 2026-12-09, the signed-in night test: "Zo" didn't find "Zое", a Cyrillic о and е): the skeletons kept
 * (migration 0016) - the ones still missing filled first (fillNameSkeletons; nightly otherwise). The filters (2026-12-09,
 * the signed-in night test - "👥 Every player is too thin"): `club` - on that Club's roster; `noContact` - no email
 * and no phone; `noGames` - no counted game; `since` - added since then (the last 24 h).
 */
export async function adminListPlayers(
  db: SqlDatabase,
  opts: { q: string; after: [string, string] | null; limit: number; club?: string | null; noContact?: boolean; noGames?: boolean; since?: number | null },
): Promise<{ players: AdminPlayerRow[]; clubs: AdminPlayerClubRow[] }> {
  const key = opts.q ? nameKey(opts.q) : '';
  const lower = opts.q.toLowerCase();
  const digits = opts.q.replace(/\D/g, '');
  const skel = opts.q ? skeleton(opts.q) : '';
  if (skel) await fillNameSkeletons(db, 5_000);
  const { results: players } = await db
    .prepare(
      `SELECT p.id, p.display_name, p.name_key, p.email_norm, p.phone_norm, p.user_id, pr.rating, pr.games, p.created_at,
              cu.name AS added_by_name, cu.email AS added_by_email
       FROM players p LEFT JOIN player_ratings pr ON pr.player_id = p.id LEFT JOIN users cu ON cu.id = p.created_by
       WHERE p.merged_into IS NULL AND NOT EXISTS (SELECT 1 FROM player_graveyard pg WHERE pg.player_id = p.id)
         AND (?8 IS NULL OR EXISTS (SELECT 1 FROM club_players cf WHERE cf.player_id = p.id AND cf.space_id = ?8))
         AND (?9 = 0 OR (p.email_norm IS NULL AND p.phone_norm IS NULL))
         AND (?10 = 0 OR COALESCE(pr.games, 0) = 0)
         AND (?11 IS NULL OR p.created_at >= ?11)
         AND EXISTS (SELECT 1 FROM club_players cp JOIN spaces s ON s.id = cp.space_id AND s.deleted_at IS NULL WHERE cp.player_id = p.id)
         AND (?1 = '' OR instr(p.name_key, ?1) > 0 OR instr(COALESCE(p.email_norm, ''), ?2) > 0
              OR (?7 <> '' AND instr(COALESCE(p.name_skel, ''), ?7) > 0)
              OR (length(?3) >= 3 AND instr(COALESCE(p.phone_norm, ''), ?3) > 0)
              OR EXISTS (SELECT 1 FROM club_players cq JOIN spaces sq ON sq.id = cq.space_id AND sq.deleted_at IS NULL
                         WHERE cq.player_id = p.id AND (instr(cq.name_key, ?1) > 0 OR instr(lower(sq.name), ?2) > 0
                           OR (?7 <> '' AND instr(COALESCE(cq.name_skel, ''), ?7) > 0))))
         AND (?4 IS NULL OR p.name_key > ?4 OR (p.name_key = ?4 AND p.id > ?5))
       ORDER BY p.name_key, p.id LIMIT ?6`,
    )
    .bind(
      key,
      lower,
      digits,
      opts.after ? opts.after[0] : null,
      opts.after ? opts.after[1] : null,
      opts.limit,
      skel,
      opts.club ?? null,
      opts.noContact ? 1 : 0,
      opts.noGames ? 1 : 0,
      opts.since ?? null,
    )
    .all<AdminPlayerRow>();
  if (players.length === 0) return { players, clubs: [] };
  const { results: clubs } = await db
    .prepare(
      `SELECT cp.player_id, cp.space_id, s.name AS space_name, s.serial, cp.name, cp.active
       FROM club_players cp JOIN spaces s ON s.id = cp.space_id AND s.deleted_at IS NULL
       WHERE cp.player_id IN (SELECT j.value FROM json_each(?1) AS j)
       ORDER BY s.name COLLATE NOCASE, s.id`,
    )
    .bind(JSON.stringify(players.map((p) => p.id)))
    .all<AdminPlayerClubRow>();
  return { players, clubs };
}
