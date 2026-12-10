// "Changes to my record" - every kind the owner listed (2026-12-09, the signed-in night test: players were never told
// when their record changed; the owner's D4: "games added with a date before tonight; games taken back, put back or
// edited; rating moves over 50 points at once; being added to or taken off a roster, merged or renamed. Each line
// names the Club and the manager, with '🚩 This is wrong', which raises a flag for the super admin. Send one daily
// digest email of these"). One row per player and change in record_changes (migration 0011, rebuilt by 0018):
//   voided / restored   a game taken back, put back (src/club-store.ts voidGames, restoreGame);
//   edited              its winner changed - the corrected copy in ref_id (src/nights.ts changeWinner);
//   backdated           a game sent with a date before the pool day it was sent on (amount 1), or a backup's games
//                       merged (game_id NULL, ref_id the import, amount how many of theirs) - src/clubs.ts;
//   rating_jump         a game moved them more than 50 points (amount: the move) - src/club-ratings.ts settleRatings;
//   roster_added / roster_removed   put on a roster (an existing player - a new one has no record to change), taken
//                       off it, put back;
//   merged / unmerged   a merge into them (ref_id the merge), undone;
//   renamed             renamed in a Club (ref_id the rename: club_player_renames keeps both names).
// Names are read from their own tables when the list is shown to the player herself - never copied here, never into
// an email: the daily digest says counts and Club numbers only (the anti-phishing rule in src/email.ts).
import type { Config } from './config.ts';
import type { SqlDatabase, SqlStatement } from './db.ts';
import { recordDigestEmail, type EmailSender } from './email.ts';
import { formatSerial, playersOfGames, shortName } from './club-store.ts';
import { msToTs } from './club-validate.ts';

export const CHANGE_KINDS = ['voided', 'restored', 'edited', 'backdated', 'rating_jump', 'roster_added', 'roster_removed', 'merged', 'unmerged', 'renamed'] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

/** "Changes to my record": the last 60 days. */
export const RECORD_CHANGES_MS = 60 * 24 * 60 * 60 * 1000;
/** The daily digest: at most once in this long per account (the sweep runs hourly). */
export const DIGEST_EVERY_MS = 20 * 60 * 60 * 1000;
/** ...about changes made in the last two days (a first digest never empties months of history into a mailbox). */
const DIGEST_LOOKBACK_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * One line for each of these players (a statement, for a batch or alone): who did it (an account, null for the server
 * - the 5 a.m. sweep, a rating replay), in what role, why (a take-back's typed reason, read only by the player), and
 * what it points at.
 */
export function changeStatement(
  db: SqlDatabase,
  input: {
    playerIds: string[];
    spaceId: string;
    gameId: string | null;
    kind: ChangeKind;
    actorUserId: string | null;
    role: string | null;
    reason?: string | null;
    refId?: string | null;
    amount?: number | null;
    now: number;
  },
): SqlStatement {
  return db
    .prepare(
      `INSERT INTO record_changes (player_id, space_id, game_id, kind, actor_user_id, role, reason, ref_id, amount, created_at)
       SELECT j.value, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10 FROM json_each(?1) AS j
       WHERE EXISTS (SELECT 1 FROM players p WHERE p.id = j.value)`,
    )
    .bind(
      JSON.stringify([...new Set(input.playerIds)]),
      input.spaceId,
      input.gameId,
      input.kind,
      input.actorUserId,
      input.role,
      input.reason ?? null,
      input.refId ?? null,
      input.amount ?? null,
      input.now,
    );
}

export async function recordChange(db: SqlDatabase, input: Parameters<typeof changeStatement>[1]): Promise<void> {
  if (!input.playerIds.length) return;
  await changeStatement(db, input).run();
}

/** Every player of a game, one line each (a game sent with an earlier date, its winner changed...). */
export function gameChangeStatement(
  db: SqlDatabase,
  input: { gameId: string; spaceId: string; kind: ChangeKind; actorUserId: string | null; role: string | null; reason?: string | null; refId?: string | null; amount?: number | null; now: number },
): SqlStatement {
  return db
    .prepare(
      `INSERT INTO record_changes (player_id, space_id, game_id, kind, actor_user_id, role, reason, ref_id, amount, created_at)
       SELECT gp.player_id, ?2, ?1, ?3, ?4, ?5, ?6, ?7, ?8, ?9 FROM game_players gp WHERE gp.game_id = ?1`,
    )
    .bind(input.gameId, input.spaceId, input.kind, input.actorUserId, input.role, input.reason ?? null, input.refId ?? null, input.amount ?? null, input.now);
}

/**
 * A backup merged into a Club (src/clubs.ts POST /imports/:id/merge): one 'backdated' line per player of the games it
 * added there since `since` that were played before `before` (the pool day it was merged on) - how many in `amount`,
 * the import in ref_id. A whole backup is one line, not thousands.
 */
export function importChangesStatement(
  db: SqlDatabase,
  input: { spaceId: string; importId: string; actorUserId: string; role: string | null; since: number; before: number; now: number },
): SqlStatement {
  return db
    .prepare(
      `INSERT INTO record_changes (player_id, space_id, game_id, kind, actor_user_id, role, reason, ref_id, amount, created_at)
       SELECT gp.player_id, ?1, NULL, 'backdated', ?3, ?4, NULL, ?2, COUNT(*), ?7
       FROM games g JOIN game_players gp ON gp.game_id = g.id
       WHERE g.space_id = ?1 AND g.import_id = ?2 AND g.recorded_at >= ?5 AND g.played_at < ?6
       GROUP BY gp.player_id`,
    )
    .bind(input.spaceId, input.importId, input.actorUserId, input.role, input.since, input.before, input.now);
}

// ---- what the player reads ------------------------------------------------------------------------

interface ChangeRow {
  id: number;
  kind: ChangeKind;
  created_at: number;
  role: string | null;
  reason: string | null;
  game_id: string | null;
  played_at: number | null;
  ref_id: string | null;
  amount: number | null;
  space_id: string;
  club_name: string;
  serial: number | null;
  actor_user_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  disputed: number;
}

/** A player's lines (and those of players merged into them) in live Clubs, since `since`, newest first. */
const MINE = '(rc.player_id = ?1 OR rc.player_id IN (SELECT m.id FROM players m WHERE m.merged_into = ?1))';

/**
 * The lines of "Changes to my record", as GET /players/me/changes answers them: each with its Club, who did it, why,
 * the game (its players' names in that Club) or what else it points at, whether it's new to this account (`seenAt`:
 * when it last looked; a change it made itself is never new) and whether it said "🚩 This is wrong".
 */
export async function listChanges(db: SqlDatabase, input: { playerId: string; userId: string; since: number; limit: number; seenAt: number | null }) {
  const { results } = await db
    .prepare(
      `SELECT rc.id, rc.kind, rc.created_at, rc.role, rc.reason, rc.game_id, g.played_at, rc.ref_id, rc.amount, rc.space_id,
         s.name AS club_name, s.serial, rc.actor_user_id, u.name AS actor_name, u.email AS actor_email,
         EXISTS (SELECT 1 FROM record_disputes d WHERE d.change_id = rc.id AND d.user_id = ?4) AS disputed
       FROM record_changes rc JOIN spaces s ON s.id = rc.space_id AND s.deleted_at IS NULL
       LEFT JOIN games g ON g.id = rc.game_id LEFT JOIN users u ON u.id = rc.actor_user_id
       WHERE ${MINE} AND rc.created_at >= ?2
       ORDER BY rc.created_at DESC, rc.id DESC LIMIT ?3`,
    )
    .bind(input.playerId, input.since, input.limit, input.userId)
    .all<ChangeRow>();
  // (what each kind points at, read from its own table)
  const refs = (kind: ChangeKind | ChangeKind[]) =>
    [...new Set(results.filter((r) => (Array.isArray(kind) ? kind.includes(r.kind) : r.kind === kind) && r.ref_id).map((r) => r.ref_id!))];
  const corrected = refs('edited');
  const players = await playersOfGames(db, [...new Set([...results.map((r) => r.game_id).filter((x): x is string => !!x), ...corrected])]);
  const side = (gameId: string, won: number) => (players.get(gameId) ?? []).filter((p) => p.won === won).map((p) => ({ playerId: p.player_id, name: p.name }));
  const renames = new Map<string, { old_name: string; new_name: string }>();
  const renameIds = refs('renamed');
  if (renameIds.length) {
    const { results: rs } = await db
      .prepare('SELECT id, old_name, new_name FROM club_player_renames WHERE id IN (SELECT j.value FROM json_each(?1) AS j)')
      .bind(JSON.stringify(renameIds))
      .all<{ id: string; old_name: string; new_name: string }>();
    for (const r of rs) renames.set(r.id, r);
  }
  const merges = new Map<string, { from_name: string; into_name: string; from_rosters: string; into_rosters: string }>();
  const mergeIds = refs(['merged', 'unmerged']);
  if (mergeIds.length) {
    const { results: ms } = await db
      .prepare('SELECT id, from_name, into_name, from_rosters, into_rosters FROM player_merges WHERE id IN (SELECT j.value FROM json_each(?1) AS j)')
      .bind(JSON.stringify(mergeIds))
      .all<{ id: string; from_name: string; into_name: string; from_rosters: string; into_rosters: string }>();
    for (const m of ms) merges.set(m.id, m);
  }
  const corrections = new Map<string, { played_at: number }>();
  if (corrected.length) {
    const { results: cs } = await db
      .prepare('SELECT id, played_at FROM games WHERE id IN (SELECT j.value FROM json_each(?1) AS j)')
      .bind(JSON.stringify(corrected))
      .all<{ id: string; played_at: number }>();
    for (const c of cs) corrections.set(c.id, c);
  }
  const detail = (r: ChangeRow): Record<string, unknown> => {
    switch (r.kind) {
      case 'edited':
        return r.ref_id ? { corrected: { id: r.ref_id, winners: side(r.ref_id, 1), losers: side(r.ref_id, 0), playedAt: corrections.get(r.ref_id)?.played_at ?? null } } : {};
      case 'rating_jump':
        return { delta: r.amount };
      case 'backdated':
        return { games: r.amount ?? 1, ...(r.game_id ? {} : { importId: r.ref_id }) };
      case 'renamed': {
        const n = r.ref_id ? renames.get(r.ref_id) : undefined;
        return n ? { oldName: n.old_name, newName: n.new_name } : {};
      }
      case 'merged':
      case 'unmerged': {
        const m = r.ref_id ? merges.get(r.ref_id) : undefined;
        return m ? { fromName: rosterName(m.from_rosters, r.space_id) ?? m.from_name, intoName: rosterName(m.into_rosters, r.space_id) ?? m.into_name } : {};
      }
      default:
        return {};
    }
  };
  return results.map((r) => ({
    id: r.id,
    kind: r.kind,
    at: r.created_at,
    club: { id: r.space_id, name: r.club_name, serial: formatSerial(r.serial) },
    actor: r.actor_user_id ? { userId: r.actor_user_id, name: shortName(r.actor_name, r.actor_email) } : null,
    role: r.role,
    reason: r.reason,
    game: r.game_id && r.played_at !== null ? { id: r.game_id, ts: msToTs(r.played_at), playedAt: r.played_at, winners: side(r.game_id, 1), losers: side(r.game_id, 0) } : null,
    new: isNew(r.created_at, r.actor_user_id, input.userId, input.seenAt),
    disputed: r.disputed === 1,
    detail: detail(r),
  }));
}

/** A player's name on one Club's roster as a merge's journal kept it, or null (src/merge-events.ts does the same). */
function rosterName(rows: string, spaceId: string): string | null {
  try {
    const list = JSON.parse(rows) as Array<{ space?: unknown; name?: unknown }>;
    const row = Array.isArray(list) ? list.find((r) => r && r.space === spaceId) : undefined;
    return row && typeof row.name === 'string' ? row.name : null;
  } catch {
    return null;
  }
}

/** New to this account: made after it last looked, and not by itself. */
function isNew(at: number, actor: string | null, userId: string, seenAt: number | null): boolean {
  return actor !== userId && (seenAt === null || at > seenAt);
}

/** How many lines are new to this account (the dot on 👤 My account). */
export async function unseenChanges(db: SqlDatabase, input: { playerId: string; userId: string; since: number; seenAt: number | null }): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM record_changes rc JOIN spaces s ON s.id = rc.space_id AND s.deleted_at IS NULL
       WHERE ${MINE} AND rc.created_at >= ?2 AND rc.created_at > ?3 AND (rc.actor_user_id IS NULL OR rc.actor_user_id <> ?4)`,
    )
    .bind(input.playerId, Math.max(input.since, 0), input.seenAt ?? -1, input.userId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/**
 * "🚩 This is wrong": a line of my player's (or of a player merged into them), disputed once per account. Its Club and
 * whether this was the first time (the Activity line and the super admin's flag then) - null when it isn't mine.
 */
export async function disputeChange(
  db: SqlDatabase,
  input: { id: string; changeId: number; playerId: string; userId: string; now: number },
): Promise<{ spaceId: string; created: boolean } | null> {
  const line = await db
    .prepare(`SELECT rc.id, rc.space_id FROM record_changes rc JOIN spaces s ON s.id = rc.space_id AND s.deleted_at IS NULL WHERE rc.id = ?2 AND ${MINE}`)
    .bind(input.playerId, input.changeId)
    .first<{ id: number; space_id: string }>();
  if (!line) return null;
  const r = await db
    .prepare(
      `INSERT INTO record_disputes (id, change_id, player_id, space_id, user_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT (change_id, user_id) DO NOTHING`,
    )
    .bind(input.id, line.id, input.playerId, line.space_id, input.userId, input.now)
    .run();
  return { spaceId: line.space_id, created: r.meta.changes >= 1 };
}

// ---- the daily digest ------------------------------------------------------------------------------

/** The digest's words for each kind: one, many (never a name - only what we count). */
const DIGEST_WORDS: Readonly<Record<ChangeKind, [string, string]>> = {
  voided: ['game taken back', 'games taken back'],
  restored: ['game put back', 'games put back'],
  edited: ["game's winner changed", "games' winners changed"],
  backdated: ['game added with an earlier date', 'games added with an earlier date'],
  rating_jump: ['rating move over 50 points', 'rating moves over 50 points'],
  roster_added: ['time put on a roster', 'times put on a roster'],
  roster_removed: ['time taken off a roster', 'times taken off a roster'],
  merged: ['player merged into yours', 'players merged into yours'],
  unmerged: ['merge undone', 'merges undone'],
  renamed: ['rename', 'renames'],
};

export function digestWords(kind: ChangeKind, n: number): string {
  const w = DIGEST_WORDS[kind];
  return `${n} ${n === 1 ? w[0] : w[1]}`;
}

/**
 * The daily digest (D4): to each account whose linked player has new lines - not made by the account itself - since
 * its last digest, at most once in 20 hours, unless it turned the digest off on /account (the lines are then taken as
 * told). Counts per kind and the Clubs' numbers, the link to /account#changes - nothing anyone typed. Answers how many
 * were sent.
 */
export async function sendRecordDigests(db: SqlDatabase, config: Config, email: EmailSender, now: number): Promise<number> {
  const { results } = await db
    .prepare(
      `SELECT rc.id, rc.kind, s.serial, COALESCE(p.user_id, q.user_id) AS user_id
       FROM record_changes rc JOIN players p ON p.id = rc.player_id LEFT JOIN players q ON q.id = p.merged_into
       JOIN spaces s ON s.id = rc.space_id AND s.deleted_at IS NULL
       WHERE rc.created_at >= ?1 AND COALESCE(p.user_id, q.user_id) IS NOT NULL
         AND (rc.actor_user_id IS NULL OR rc.actor_user_id <> COALESCE(p.user_id, q.user_id))
       ORDER BY rc.id LIMIT 20000`,
    )
    .bind(now - DIGEST_LOOKBACK_MS)
    .all<{ id: number; kind: ChangeKind; serial: number | null; user_id: string }>();
  const byUser = new Map<string, typeof results>();
  for (const r of results) byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r]);
  let sent = 0;
  for (const [userId, lines] of byUser) {
    const who = await db
      .prepare(
        `SELECT u.email, u.email_verified_at, u.disabled_at, ep.changes_email, ep.digest_sent_at, ep.digest_change_id
         FROM users u LEFT JOIN account_email_prefs ep ON ep.user_id = u.id WHERE u.id = ?1`,
      )
      .bind(userId)
      .first<{ email: string; email_verified_at: number | null; disabled_at: number | null; changes_email: number | null; digest_sent_at: number | null; digest_change_id: number | null }>();
    if (!who) continue;
    const fresh = lines.filter((l) => l.id > (who.digest_change_id ?? 0));
    if (!fresh.length) continue;
    if (who.digest_sent_at !== null && who.digest_sent_at > now - DIGEST_EVERY_MS) continue;
    const last = Math.max(...fresh.map((l) => l.id));
    // (claimed first, in one statement: two sweeps at once send it once; turned off, or an address that can't be
    // written to, the lines are taken as told without an email)
    const claim = await db
      .prepare(
        `INSERT INTO account_email_prefs (user_id, digest_sent_at, digest_change_id, updated_at) VALUES (?1, ?2, ?3, ?2)
         ON CONFLICT (user_id) DO UPDATE SET digest_sent_at = excluded.digest_sent_at, digest_change_id = excluded.digest_change_id
         WHERE COALESCE(account_email_prefs.digest_change_id, 0) < excluded.digest_change_id
           AND (account_email_prefs.digest_sent_at IS NULL OR account_email_prefs.digest_sent_at <= ?4)
         RETURNING user_id`,
      )
      .bind(userId, now, last, now - DIGEST_EVERY_MS)
      .first<{ user_id: string }>();
    if (!claim) continue;
    if (who.changes_email === 0 || who.email_verified_at === null || who.disabled_at !== null) continue;
    const counts = new Map<ChangeKind, number>();
    for (const l of fresh) counts.set(l.kind, (counts.get(l.kind) ?? 0) + 1);
    const serials = [...new Set(fresh.map((l) => formatSerial(l.serial)).filter((s): s is string => s !== null))];
    try {
      await email.send(
        recordDigestEmail(who.email.toLowerCase(), `${config.appOrigin}/account#changes`, {
          counts: CHANGE_KINDS.filter((k) => counts.has(k)).map((k) => digestWords(k, counts.get(k)!)),
          serials,
        }),
      );
      sent++;
    } catch (err) {
      console.error('[accounts] record digest email failed:', err instanceof Error ? err.message : 'unknown error');
    }
  }
  return sent;
}
