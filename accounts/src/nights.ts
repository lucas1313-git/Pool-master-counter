// 🌙 The end of the evening (2026-12-09, the signed-in night test: "the evening never ended" - End night closed
// nothing, the server never emailed results, the report came from the device's own data, the opt-in hid inside a
// rating popup, and players were never told when their record changed; the owner's B3, D1, D2, D3). Migration 0018:
//   * a night is a Club's day session (one per pool day, 5 a.m. to 5 a.m.): what each player did in it - games, wins
//     and losses, races won, their rating before → after, their best streak (nightPlayers) - from the server's own
//     games, the ones the Club's Leaderboard shows (not taken back, not ⏳ held, nobody in the 🪦 Graveyard);
//   * 🌙 Close the night (POST .../sessions/:id/update with endedAt) or the 5 a.m. boundary in the night's own time
//     zone (the nightly cron and the Node server's hourly sweep - nightSweep): each player linked to an account gets
//     "Your night at Club № ..." once (night_results), unless they turned it off on /account (account_email_prefs);
//   * 📧 Email the night's results: to the Club's players who get it (🔔 report: club_players.report_email - on for
//     the nights they play unless turned off; on every night when turned on), at most once in 10 minutes a night
//     (night_mail);
//   * what changed after a night was closed is kept, with why (night_changes) - the "Tonight" panel lists it;
//   * ✏️ Change winner…: the game taken back and a corrected copy recorded in its place (changeWinner).
// Emails carry only numbers the server counted, the Club's number and links (src/email.ts): never a name or anything
// else someone typed.
import type { Config } from './config.ts';
import type { SqlDatabase, SqlStatement } from './db.ts';
import { nightPlayerEmail, type EmailSender, type NightNumbers } from './email.ts';
import { invalidInput } from './errors.ts';
import { isId, newId } from './crypto.ts';
import { settleRatings } from './club-ratings.ts';
import {
  authority,
  dedupKey,
  formatSerial,
  gameShownSql,
  heldPlace,
  insertGames,
  live,
  playersOfGames,
  sm,
  voidGames,
  type GameRow,
  type PreparedGame,
  type SessionRow,
  type VoidRole,
} from './club-store.ts';
import { cleanTimeZone, poolDay } from './club-validate.ts';
import { gameChangeStatement, sendRecordDigests } from './record-changes.ts';
import { recordSpaceEvents, type Actor, type SpaceRole } from './space-store.ts';
import type { JsonObject } from './validate.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** 📧 The Club-wide results email: at most once in this long per night. */
export const NIGHT_MAIL_EVERY_MS = 10 * MIN;
/**
 * A night the 5 a.m. sweep closes emails its players only when it ended less than this long ago: day sessions left
 * open from before this feature (or a Club quiet for weeks) close silently - nobody wants last month's night by email.
 */
export const NIGHT_EMAIL_FRESH_MS = 2 * DAY;
/** Nights closed (and emails sent) per sweep at most - the rest at the next one. */
const SWEEP_SESSIONS = 500;
const SWEEP_EMAILS = 500;

// ---- the session as answered (src/clubs.ts uses it too) ----

export function sessionJson(s: SessionRow) {
  return {
    id: s.id,
    kind: s.kind,
    label: s.label,
    day: s.day,
    startedAt: s.started_at,
    endedAt: s.ended_at,
    fromImport: s.import_id !== null,
    gameCount: s.game_count ?? 0,
  };
}

// ---- a pool day's 5 a.m. -------------------------------------------------------------------------

/** The first minute in [lo, hi] (ms) whose pool day in `tz` is `day` or later - poolDay only ever moves forward. */
function firstMinuteReaching(day: string, tz: string, loMs: number, hiMs: number): number {
  let lo = Math.floor(loMs / MIN);
  let hi = Math.ceil(hiMs / MIN);
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (poolDay(mid * MIN, tz) >= day) hi = mid;
    else lo = mid + 1;
  }
  return lo * MIN;
}

/** "2026-12-08" -> "2026-12-09". */
export function nextDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** When a pool day ends in a time zone: the 5 a.m. after it, there (a time zone is 12 hours behind to 14 ahead). */
export function poolDayEndMs(day: string, tz: string): number {
  const next = nextDay(day);
  const base = Date.parse(`${next}T05:00:00Z`);
  return firstMinuteReaching(next, tz, base - 16 * HOUR, base + 16 * HOUR);
}

/** When the pool day `ms` is in began, in a time zone (its 5 a.m.). */
export function poolDayStartMs(ms: number, tz: string): number {
  return firstMinuteReaching(poolDay(ms, tz), tz, ms - 30 * HOUR, ms);
}

// ---- what each player did in one night ------------------------------------------------------------

export interface NightPlayer extends NightNumbers {
  playerId: string;
  /** their name on the Club's roster now (after renames and merges), else the name the game was recorded under */
  name: string;
}

/**
 * Each player's night in a session (`only`: one player), from the games the Club shows: games, wins, losses, races
 * won, the rating before their first counted game of it → after their last (null while not worked out, or nothing
 * counted - a ⏳ Club's), the longest run of wins in a row. By wins, then the fewest losses, then name.
 */
export async function nightPlayers(db: SqlDatabase, spaceId: string, sessionId: string, only: string | null = null): Promise<NightPlayer[]> {
  const { results } = await db
    .prepare(
      `SELECT gp.player_id, gp.won, gp.counted, gp.rating_before, gp.rating_after, g.won_race, COALESCE(cp.name, gp.name) AS name
       FROM games g JOIN game_players gp ON gp.game_id = g.id
       LEFT JOIN club_players cp ON cp.space_id = g.space_id AND cp.player_id = gp.player_id
       WHERE g.session_id = ?1 AND g.space_id = ?2 AND ${gameShownSql('g')} AND (?3 IS NULL OR gp.player_id = ?3)
       ORDER BY g.played_at, g.ord`,
    )
    .bind(sessionId, spaceId, only)
    .all<{ player_id: string; won: number; counted: number; rating_before: number | null; rating_after: number | null; won_race: number; name: string }>();
  const byId = new Map<string, NightPlayer & { run: number }>();
  for (const r of results) {
    let p = byId.get(r.player_id);
    if (!p) {
      p = { playerId: r.player_id, name: r.name, games: 0, wins: 0, losses: 0, racesWon: 0, ratingBefore: null, ratingAfter: null, bestStreak: 0, run: 0 };
      byId.set(r.player_id, p);
    }
    p.games += 1;
    if (r.won === 1) {
      p.wins += 1;
      p.run += 1;
      p.bestStreak = Math.max(p.bestStreak, p.run);
      if (r.won_race === 1) p.racesWon += 1;
    } else {
      p.losses += 1;
      p.run = 0;
    }
    if (r.counted === 1 && r.rating_after !== null) {
      if (p.ratingBefore === null) p.ratingBefore = r.rating_before;
      p.ratingAfter = r.rating_after;
    }
  }
  return [...byId.values()]
    .map(({ run: _run, ...p }) => p)
    .sort((a, b) => b.wins - a.wins || a.losses - b.losses || a.name.localeCompare(b.name));
}

/** A night's games the Club shows, and how many players played them. */
export async function nightCounts(db: SqlDatabase, sessionId: string): Promise<{ games: number; players: number }> {
  const row = await db
    .prepare(
      `SELECT COUNT(DISTINCT g.id) AS games, COUNT(DISTINCT gp.player_id) AS players
       FROM games g JOIN game_players gp ON gp.game_id = g.id WHERE g.session_id = ?1 AND ${gameShownSql('g')}`,
    )
    .bind(sessionId)
    .first<{ games: number; players: number }>();
  return { games: row?.games ?? 0, players: row?.players ?? 0 };
}

// ---- 🌙 a night closed: "Your night at Club № ..." -----------------------------------------------

/**
 * Each player of the night linked to an account, queued for their email - once per night and player, whatever
 * reopens and closes it again (night_results' key). How many were queued now.
 */
export async function queueNightResults(db: SqlDatabase, session: { id: string; space_id: string }, now: number): Promise<number> {
  const r = await db
    .prepare(
      `INSERT INTO night_results (session_id, player_id, user_id, space_id, queued_at)
       SELECT ?1, gp.player_id, MIN(p.user_id), ?2, ?3
       FROM games g JOIN game_players gp ON gp.game_id = g.id JOIN players p ON p.id = gp.player_id
       WHERE g.session_id = ?1 AND g.space_id = ?2 AND ${gameShownSql('g')} AND p.user_id IS NOT NULL
       GROUP BY gp.player_id
       ON CONFLICT (session_id, player_id) DO NOTHING`,
    )
    .bind(session.id, session.space_id, now)
    .run();
  return r.meta.changes;
}

/**
 * The "Your night at ..." emails waiting (one night's, or all), each claimed before it goes (two sweeps at once send it
 * once); skipped - and kept as told - when the account turned them off, its address isn't confirmed or the account is
 * disabled, the Club is gone, or none of their games of that night count any more. How many went.
 */
export async function sendNightResults(
  db: SqlDatabase,
  config: Config,
  email: EmailSender,
  now: number,
  opts: { sessionId?: string; limit?: number } = {},
): Promise<number> {
  const { results } = await db
    .prepare(
      `SELECT nr.session_id, nr.player_id, nr.space_id, u.email, u.email_verified_at, u.disabled_at, ep.night_email,
         s.serial, s.deleted_at, cs.day
       FROM night_results nr JOIN users u ON u.id = nr.user_id JOIN spaces s ON s.id = nr.space_id JOIN club_sessions cs ON cs.id = nr.session_id
       LEFT JOIN account_email_prefs ep ON ep.user_id = nr.user_id
       WHERE nr.sent_at IS NULL AND (?1 IS NULL OR nr.session_id = ?1)
       ORDER BY nr.queued_at LIMIT ?2`,
    )
    .bind(opts.sessionId ?? null, opts.limit ?? SWEEP_EMAILS)
    .all<{
      session_id: string;
      player_id: string;
      space_id: string;
      email: string;
      email_verified_at: number | null;
      disabled_at: number | null;
      night_email: number | null;
      serial: number | null;
      deleted_at: number | null;
      day: string | null;
    }>();
  let sent = 0;
  for (const r of results) {
    const night = r.deleted_at === null ? (await nightPlayers(db, r.space_id, r.session_id, r.player_id))[0] : undefined;
    const skipped =
      r.deleted_at !== null ? 'gone' : r.night_email === 0 ? 'off' : r.email_verified_at === null || r.disabled_at !== null ? 'unconfirmed' : !night ? 'no_games' : null;
    const claim = await db
      .prepare('UPDATE night_results SET sent_at = ?3, skipped = ?4 WHERE session_id = ?1 AND player_id = ?2 AND sent_at IS NULL')
      .bind(r.session_id, r.player_id, now, skipped)
      .run();
    if (claim.meta.changes !== 1 || skipped !== null || !night) continue;
    try {
      await email.send(
        nightPlayerEmail(r.email.toLowerCase(), `${config.appOrigin}/account#last-night`, `${config.appOrigin}/account#emails`, {
          serial: formatSerial(r.serial),
          day: r.day,
          games: night.games,
          wins: night.wins,
          losses: night.losses,
          racesWon: night.racesWon,
          ratingBefore: night.ratingBefore,
          ratingAfter: night.ratingAfter,
          bestStreak: night.bestStreak,
        }),
      );
      sent++;
    } catch (err) {
      console.error('[accounts] night email failed:', err instanceof Error ? err.message : 'unknown error');
    }
  }
  return sent;
}

/**
 * 🌙 The 5 a.m. boundary (D3.2): every open day session of a live Club whose pool day has ended in its own time zone -
 * the zone its latest game was sent with, else UTC (a night in Toronto ends at 10:00 UTC) - is closed at that 5 a.m.,
 * and its players linked to an account queued for their email (a night that ended more than two days ago closes
 * without emails). Written into the Club's Activity as session_closed by nobody ("session:<id>;auto"). The nights closed.
 */
export async function closeNights(db: SqlDatabase, now: number): Promise<Array<{ sessionId: string; spaceId: string; endedAt: number; queued: number }>> {
  // (no pool day anywhere is later than UTC+14's: a session of a later day can't have ended yet)
  const latest = poolDay(now, 'Etc/GMT-14');
  const { results } = await db
    .prepare(
      `SELECT cs.id, cs.space_id, cs.day, cs.started_at,
         (SELECT g.time_zone FROM games g WHERE g.session_id = cs.id AND g.time_zone IS NOT NULL ORDER BY g.played_at DESC, g.ord DESC LIMIT 1) AS tz
       FROM club_sessions cs JOIN spaces s ON s.id = cs.space_id AND s.deleted_at IS NULL
       WHERE cs.kind = 'day' AND cs.ended_at IS NULL AND cs.day IS NOT NULL AND cs.day < ?1
       ORDER BY cs.day, cs.id LIMIT ?2`,
    )
    .bind(latest, SWEEP_SESSIONS)
    .all<{ id: string; space_id: string; day: string; started_at: number; tz: string | null }>();
  const closed: Array<{ sessionId: string; spaceId: string; endedAt: number; queued: number }> = [];
  for (const s of results) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.day)) continue;
    const tz = cleanTimeZone(s.tz) ?? 'UTC';
    if (poolDay(now, tz) <= s.day) continue;
    const endedAt = Math.max(s.started_at, Math.min(now, poolDayEndMs(s.day, tz)));
    const r = await db.prepare('UPDATE club_sessions SET ended_at = ?2 WHERE id = ?1 AND ended_at IS NULL').bind(s.id, endedAt).run();
    if (r.meta.changes !== 1) continue;
    const queued = now - endedAt < NIGHT_EMAIL_FRESH_MS ? await queueNightResults(db, s, now) : 0;
    closed.push({ sessionId: s.id, spaceId: s.space_id, endedAt, queued });
  }
  if (closed.length) {
    try {
      await recordSpaceEvents(db, closed.map((x) => ({ type: 'session_closed' as const, spaceId: x.spaceId, actorUserId: null, detail: `session:${x.sessionId};auto` })), now);
    } catch (err) {
      console.error('[accounts] space audit write failed:', err instanceof Error ? err.message : 'unknown error');
    }
  }
  return closed;
}

/**
 * The hourly part of the housekeeping (src/worker.ts's cron, the Node server's sweep): the nights over closed, rating
 * moves still pending worked out (the emails say ratings), the "Your night at" emails sent, the daily digests of
 * changes to players' records (src/record-changes.ts).
 */
export async function nightSweep(db: SqlDatabase, config: Config, email: EmailSender, now: number): Promise<void> {
  await closeNights(db, now);
  await settleRatings(db, now);
  await sendNightResults(db, config, email, now);
  await sendRecordDigests(db, config, email, now);
}

// ---- 📧 the Club-wide results email ----------------------------------------------------------------

export interface NightRecipient {
  userId: string;
  email: string;
  playerId: string;
  /** the player's name on the Club's roster - for the list shown before sending, never emailed */
  name: string;
  /** a member of the Club: the link opens the night on /manage (else their own night on /account) */
  member: boolean;
}

/**
 * Who gets a night's results (D1.2): the accounts linked to the Club's players - active, a place they hold, not in the
 * 🪦 Graveyard - with a confirmed address, an enabled account, and 🔔 report on: turned on (every night), or left as
 * it is (the nights they played). Nobody else: an address a manager typed is never emailed. playedOnly (an admin's
 * "only the players of this night" - 2026-12-21): those of them who played it, 🔔 not turned off.
 */
export async function nightRecipients(db: SqlDatabase, spaceId: string, sessionId: string, opts: { playedOnly?: boolean } = {}): Promise<NightRecipient[]> {
  const played = `EXISTS (
           SELECT 1 FROM games g JOIN game_players gp ON gp.game_id = g.id
           WHERE g.session_id = ?2 AND gp.player_id = cp.player_id AND ${gameShownSql('g')})`;
  const report = opts.playedOnly ? `(cp.report_email IS NULL OR cp.report_email = 1) AND ${played}` : `(cp.report_email = 1 OR (cp.report_email IS NULL AND ${played}))`;
  const { results } = await db
    .prepare(
      `SELECT u.id AS user_id, u.email, cp.player_id, cp.name,
         EXISTS (SELECT 1 FROM space_members m WHERE m.space_id = cp.space_id AND m.user_id = u.id) AS member
       FROM club_players cp JOIN players p ON p.id = cp.player_id AND p.merged_into IS NULL JOIN users u ON u.id = p.user_id
       WHERE cp.space_id = ?1 AND cp.active = 1 AND cp.declined_at IS NULL AND ${heldPlace('cp')}
         AND u.email_verified_at IS NOT NULL AND u.disabled_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM player_graveyard pg WHERE pg.player_id = cp.player_id)
         AND ${report}
       ORDER BY u.id`,
    )
    .bind(spaceId, sessionId)
    .all<{ user_id: string; email: string; player_id: string; name: string | null; member: number }>();
  return results.map((r) => ({ userId: r.user_id, email: r.email.toLowerCase(), playerId: r.player_id, name: r.name ?? '', member: r.member === 1 }));
}

/**
 * 📱 The phones on the accounts of `userIds` (the night's recipients - nightRecipients), for the owner and managers to
 * text the night's report from their own phone (GET .../night/texts): user id → its number as stored ("+15551234567");
 * an account without one is left out.
 */
export async function recipientPhones(db: SqlDatabase, userIds: string[]): Promise<Map<string, string>> {
  if (!userIds.length) return new Map();
  const { results } = await db
    .prepare('SELECT id, phone FROM users WHERE id IN (SELECT j.value FROM json_each(?1) AS j) AND phone IS NOT NULL')
    .bind(JSON.stringify(userIds))
    .all<{ id: string; phone: string }>();
  return new Map(results.filter((r) => r.phone).map((r) => [r.id, r.phone]));
}

/**
 * The Club-wide email claimed for this night by someone who records its games (checked again here): ok, or how many
 * seconds until it may go again (once in 10 minutes), or not allowed (null).
 */
export async function claimNightMail(
  db: SqlDatabase,
  input: { sessionId: string; spaceId: string; actor: Actor; now: number },
): Promise<{ ok: true } | { ok: false; retryAfter: number } | null> {
  const row = await db
    .prepare(
      `INSERT INTO night_mail (session_id, space_id, sent_count, last_sent_at, last_sent_by)
       SELECT ?1, ?2, 1, ?3, ?4 WHERE ${live(2)} AND ${authority(2, 4, 6, ['owner', 'manager', 'starter'])}
       ON CONFLICT (session_id) DO UPDATE SET sent_count = night_mail.sent_count + 1, last_sent_at = excluded.last_sent_at,
         last_sent_by = excluded.last_sent_by
       WHERE night_mail.last_sent_at <= ?5
       RETURNING sent_count`,
    )
    .bind(input.sessionId, input.spaceId, input.now, input.actor.userId, input.now - NIGHT_MAIL_EVERY_MS, sm(input.actor))
    .first<{ sent_count: number }>();
  if (row) return { ok: true };
  const last = await nightMailLog(db, input.sessionId);
  if (last && last.lastAt > input.now - NIGHT_MAIL_EVERY_MS) return { ok: false, retryAfter: Math.max(1, Math.ceil((last.lastAt + NIGHT_MAIL_EVERY_MS - input.now) / 1000)) };
  return null;
}

export async function nightMailLog(db: SqlDatabase, sessionId: string): Promise<{ count: number; lastAt: number } | null> {
  const row = await db.prepare('SELECT sent_count, last_sent_at FROM night_mail WHERE session_id = ?1').bind(sessionId).first<{ sent_count: number; last_sent_at: number }>();
  return row ? { count: row.sent_count, lastAt: row.last_sent_at } : null;
}

// ---- what changed after the night was closed ------------------------------------------------------

export type NightChangeKind = 'reopened' | 'added' | 'voided' | 'restored' | 'edited';

/**
 * A change to some games, kept when their night was closed before it (D1.1: "Later changes need a reason and are
 * listed"): who, why. A statement - for the change's own batch, or alone.
 */
export function nightChangesStatement(
  db: SqlDatabase,
  input: { gameIds: string[]; kind: Exclude<NightChangeKind, 'reopened'>; actorUserId: string | null; reason: string | null; now: number },
): SqlStatement {
  return db
    .prepare(
      `INSERT INTO night_changes (id, space_id, session_id, game_id, kind, actor_user_id, reason, created_at)
       SELECT lower(hex(randomblob(16))), g.space_id, g.session_id, g.id, ?2, ?3, ?4, ?5
       FROM games g JOIN club_sessions cs ON cs.id = g.session_id
       WHERE g.id IN (SELECT j.value FROM json_each(?1) AS j) AND cs.ended_at IS NOT NULL AND cs.ended_at <= ?5`,
    )
    .bind(JSON.stringify(input.gameIds), input.kind, input.actorUserId, input.reason, input.now);
}

export async function noteNightChanges(db: SqlDatabase, input: Parameters<typeof nightChangesStatement>[1]): Promise<void> {
  if (!input.gameIds.length) return;
  await nightChangesStatement(db, input).run();
}

/** A closed night opened again - with why. */
export async function noteReopened(db: SqlDatabase, input: { spaceId: string; sessionId: string; actorUserId: string; reason: string; now: number }): Promise<void> {
  await db
    .prepare("INSERT INTO night_changes (id, space_id, session_id, game_id, kind, actor_user_id, reason, created_at) VALUES (?1, ?2, ?3, NULL, 'reopened', ?4, ?5, ?6)")
    .bind(newId(), input.spaceId, input.sessionId, input.actorUserId, input.reason, input.now)
    .run();
}

/** A night's later changes, newest first - who by their account's name (else their address before the @). */
export async function nightChangeList(db: SqlDatabase, sessionId: string) {
  const { results } = await db
    .prepare(
      `SELECT nc.kind, nc.created_at, nc.actor_user_id, u.name AS actor_name, u.email AS actor_email, nc.reason, nc.game_id
       FROM night_changes nc LEFT JOIN users u ON u.id = nc.actor_user_id
       WHERE nc.session_id = ?1 ORDER BY nc.created_at DESC, nc.rowid DESC LIMIT 200`,
    )
    .bind(sessionId)
    .all<{ kind: NightChangeKind; created_at: number; actor_user_id: string | null; actor_name: string | null; actor_email: string | null; reason: string | null; game_id: string | null }>();
  return results;
}

/** Whether a game's night is closed (a put-back then needs a reason). */
export async function gameNightClosed(db: SqlDatabase, gameId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS x FROM games g JOIN club_sessions cs ON cs.id = g.session_id WHERE g.id = ?1 AND cs.ended_at IS NOT NULL')
    .bind(gameId)
    .first<{ x: number }>();
  return row !== null;
}

// ---- ✏️ Change winner… ------------------------------------------------------------------------------

export interface Correction {
  winners: string[];
  losers: string[];
}

/**
 * The sides a change of winner asks for (D1.4): every player of the game exactly once, both sides with someone on
 * them, and not the result it has now. 400 (field "winners" / "losers") otherwise.
 */
export function readCorrection(body: JsonObject, players: Array<{ player_id: string; won: number }>): Correction {
  const side = (field: 'winners' | 'losers'): string[] => {
    const v = body[field];
    if (!Array.isArray(v) || v.length < 1 || v.length > 16 || !v.every((x) => isId(x))) throw invalidInput(field, `${field} lists 1 to 16 player ids of this game.`);
    return v as string[];
  };
  const winners = side('winners');
  const losers = side('losers');
  const all = [...winners, ...losers];
  const ids = new Set(players.map((p) => p.player_id));
  if (new Set(all).size !== all.length || all.length !== ids.size || !all.every((id) => ids.has(id))) {
    throw invalidInput('winners', 'Put every player of this game on one side, once.');
  }
  const now = new Set(players.filter((p) => p.won === 1).map((p) => p.player_id));
  if (winners.length === now.size && winners.every((id) => now.has(id))) throw invalidInput('winners', 'That is the result the game has now.');
  return { winners, losers };
}

/** A correction kept with a request (game_void_requests.correction), read back - null when it isn't one. */
export function parseCorrection(text: string | null): Correction | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text) as { winners?: unknown; losers?: unknown };
    const ok = (x: unknown): x is string[] => Array.isArray(x) && x.length > 0 && x.every((id) => isId(id));
    return v && ok(v.winners) && ok(v.losers) ? { winners: v.winners, losers: v.losers } : null;
  } catch {
    return null;
  }
}

export type ChangeWinnerOutcome = { kind: 'ok'; id: string } | { kind: 'taken' } | { kind: 'not_allowed' } | { kind: 'conflict' } | { kind: 'full' } | { kind: 'quota' };

/**
 * ✏️ Change winner (D1.4): the corrected copy recorded first - the same session, the same time (or a millisecond or
 * three later, when that result at that time is stored already: changed back to what it was), its players under their
 * names on the roster now, its details as they were, held as the game was, recorded by whoever recorded the game,
 * pointing at it (corrected_from) - then the game taken back with the reason, by these rights (`roles`, `ownOnly`: as
 * a take-back - src/clubs.ts voidPlan). Never two results for one game: a take-back that loses a race takes the copy
 * back again. Each player of the game gets an 'edited' line in "Changes to my record" (the copy in ref_id), and a
 * closed night keeps the change. The caller settles the ratings.
 */
export async function changeWinner(
  db: SqlDatabase,
  input: {
    game: GameRow;
    correction: Correction;
    actor: Actor;
    reason: string;
    role: VoidRole;
    roles: readonly SpaceRole[];
    ownOnly: boolean;
    requestStatus?: 'approved' | 'closed';
    now: number;
    maxBytes: number;
  },
): Promise<ChangeWinnerOutcome> {
  const { game: g, correction, actor, now } = input;
  const all = [...correction.winners, ...correction.losers];
  const { results: rosterNames } = await db
    .prepare('SELECT player_id, name FROM club_players WHERE space_id = ?1 AND player_id IN (SELECT j.value FROM json_each(?2) AS j)')
    .bind(g.space_id, JSON.stringify(all))
    .all<{ player_id: string; name: string }>();
  const names = new Map(rosterNames.map((r) => [r.player_id, r.name]));
  const old = (await playersOfGames(db, [g.id])).get(g.id) ?? [];
  const score = new Map(old.map((p) => [p.player_id, p.score]));
  const oldName = new Map(old.map((p) => [p.player_id, p.name]));
  let at: number | null = null;
  for (let k = 0; k < 4 && at === null; k++) {
    const taken = await db.prepare('SELECT 1 AS x FROM games WHERE dedup_key = ?1').bind(dedupKey(g.played_at + k, correction.winners, correction.losers)).first<{ x: number }>();
    if (!taken) at = g.played_at + k;
  }
  if (at === null) return { kind: 'conflict' };
  const id = newId();
  const player = (pid: string, won: boolean) => ({ id: pid, won, name: names.get(pid) ?? oldName.get(pid) ?? '', score: score.get(pid) ?? null });
  const copy: PreparedGame = {
    id,
    clientId: null,
    sessionId: g.session_id,
    day: g.session_day ?? poolDay(g.played_at, cleanTimeZone(g.time_zone) ?? 'UTC'),
    playedAt: at,
    gameType: g.game_type,
    gameLabel: g.game_label,
    unit: g.unit,
    target: g.target,
    isTeam: g.is_team === 1,
    rotating: g.rotating === 1,
    raceId: g.race_id,
    raceTarget: g.race_target,
    wonRace: g.won_race === 1,
    raceCount: g.race_count,
    // (the game's MVP stays only on the side that won it now)
    mvpId: g.mvp_player_id && correction.winners.includes(g.mvp_player_id) ? g.mvp_player_id : null,
    durationMs: g.duration_ms,
    ballsLeft: g.balls_left,
    pointsGap: g.points_gap,
    skunk: g.skunk === 1,
    weight: g.weight,
    details: g.details,
    players: [...correction.winners.map((pid) => player(pid, true)), ...correction.losers.map((pid) => player(pid, false))],
    timeZone: g.time_zone,
  };
  const inserted = await insertGames(db, {
    spaceId: g.space_id,
    actor,
    games: [copy],
    source: g.source === 'import' ? 'import' : 'live',
    importId: g.import_id,
    now,
    maxBytes: input.maxBytes,
    held: g.held,
  });
  if (inserted.kind === 'not_allowed' || inserted.kind === 'not_on_roster') return { kind: 'not_allowed' };
  if (inserted.kind === 'full') return { kind: 'full' };
  if (inserted.kind === 'quota') return { kind: 'quota' };
  // (🎱 the copy carries no table or rack number - the original still holds that rack until it's taken back below; a
  // duplicate of a rack, or the same time and players stored already: nothing to change into)
  if (inserted.kind === 'duplicate' || !inserted.inserted.length) return { kind: 'conflict' };
  await db.prepare('UPDATE games SET recorded_by = ?2, corrected_from = ?3 WHERE id = ?1').bind(id, g.recorded_by, g.id).run();
  const done = await voidGames(db, {
    spaceId: g.space_id,
    gameIds: [g.id],
    actor,
    now,
    reason: input.reason,
    role: input.role,
    roles: input.roles,
    ownOnly: input.ownOnly,
    record: false,
    requestStatus: input.requestStatus,
  });
  if (!done.length) {
    // (taken back meanwhile, or the rights went: the copy goes too - one result per game)
    await voidGames(db, { spaceId: g.space_id, gameIds: [id], actor, now, reason: input.reason, role: input.role, roles: ['owner', 'manager', 'starter'], ownOnly: false, record: false });
    return { kind: 'taken' };
  }
  await db.batch([
    gameChangeStatement(db, { gameId: g.id, spaceId: g.space_id, kind: 'edited', actorUserId: actor.userId, role: input.role, reason: input.reason, refId: id, now }),
    nightChangesStatement(db, { gameIds: [g.id], kind: 'edited', actorUserId: actor.userId, reason: input.reason, now }),
  ]);
  return { kind: 'ok', id };
}

// ---- 🔔 who gets the results, and the account's own emails -----------------------------------------

export interface EmailPrefs {
  nightEmail: boolean;
  changesEmail: boolean;
  changesSeenAt: number | null;
}

export async function emailPrefs(db: SqlDatabase, userId: string): Promise<EmailPrefs> {
  const row = await db
    .prepare('SELECT night_email, changes_email, changes_seen_at FROM account_email_prefs WHERE user_id = ?1')
    .bind(userId)
    .first<{ night_email: number; changes_email: number; changes_seen_at: number | null }>();
  return { nightEmail: row ? row.night_email === 1 : true, changesEmail: row ? row.changes_email === 1 : true, changesSeenAt: row?.changes_seen_at ?? null };
}

export async function setEmailPrefs(db: SqlDatabase, userId: string, change: { nightEmail?: boolean | null; changesEmail?: boolean | null; changesSeenAt?: number | null }, now: number): Promise<void> {
  const flag = (v: boolean | null | undefined) => (v === undefined || v === null ? null : v ? 1 : 0);
  await db
    .prepare(
      `INSERT INTO account_email_prefs (user_id, night_email, changes_email, changes_seen_at, updated_at)
       VALUES (?1, COALESCE(?2, 1), COALESCE(?3, 1), ?4, ?5)
       ON CONFLICT (user_id) DO UPDATE SET night_email = COALESCE(?2, night_email), changes_email = COALESCE(?3, changes_email),
         changes_seen_at = COALESCE(?4, changes_seen_at), updated_at = ?5`,
    )
    .bind(userId, flag(change.nightEmail), flag(change.changesEmail), change.changesSeenAt ?? null, now)
    .run();
}

/**
 * 🔔 report set by a manager (/manage › Edit…, D2.1) for a player linked to an account - never turned back on when the
 * player turned it off herself (checked again in the statement), checked again for the role. The outcome.
 */
export async function setReportEmailByManager(
  db: SqlDatabase,
  input: { spaceId: string; playerId: string; on: boolean; actor: Actor },
): Promise<'ok' | 'player_choice' | 'not_linked' | 'gone'> {
  const row = await db
    .prepare(
      `SELECT cp.report_email, cp.report_email_by, p.user_id FROM club_players cp JOIN players p ON p.id = cp.player_id
       WHERE cp.space_id = ?1 AND cp.player_id = ?2 AND cp.declined_at IS NULL`,
    )
    .bind(input.spaceId, input.playerId)
    .first<{ report_email: number | null; report_email_by: string | null; user_id: string | null }>();
  if (!row) return 'gone';
  if (!row.user_id) return 'not_linked';
  if (input.on && row.report_email === 0 && row.report_email_by === 'player') return 'player_choice';
  const r = await db
    .prepare(
      `UPDATE club_players SET report_email = ?3, report_email_by = 'manager'
       WHERE space_id = ?1 AND player_id = ?2 AND declined_at IS NULL AND ${live(1)} AND ${authority(1, 4, 5, ['owner', 'manager'])}
         AND NOT (?3 = 1 AND COALESCE(report_email, -1) = 0 AND COALESCE(report_email_by, '') = 'player')`,
    )
    .bind(input.spaceId, input.playerId, input.on ? 1 : 0, input.actor.userId, sm(input.actor))
    .run();
  return r.meta.changes >= 1 ? 'ok' : 'gone';
}

/** 🔔 report set by the player herself (the Day Report's "🔔 Send me the day's report", /account): her place in that Club. */
export async function setReportEmailByPlayer(db: SqlDatabase, input: { spaceId: string; playerId: string; on: boolean }): Promise<boolean> {
  const r = await db
    .prepare(
      `UPDATE club_players SET report_email = ?3, report_email_by = 'player'
       WHERE space_id = ?1 AND player_id = ?2 AND declined_at IS NULL AND ${heldPlace('club_players')} AND ${live(1)}`,
    )
    .bind(input.spaceId, input.playerId, input.on ? 1 : 0)
    .run();
  return r.meta.changes >= 1;
}

/** A player's 🔔 report in each Club of theirs (on unless turned off). */
export async function reportEmailsOf(db: SqlDatabase, playerId: string): Promise<Map<string, boolean>> {
  const { results } = await db.prepare('SELECT space_id, report_email FROM club_players WHERE player_id = ?1').bind(playerId).all<{ space_id: string; report_email: number | null }>();
  return new Map(results.map((r) => [r.space_id, r.report_email !== 0]));
}

// ---- 🌙 "Your last night" (/account, the 👤 menu) ---------------------------------------------------

/**
 * A player's latest nights (day sessions with a game of theirs the Club shows, in live Clubs), newest first: the Club,
 * the night's day and times, their numbers - and, `withList`, their games of it in order: the result, who with and
 * against (names on that Club's roster now), their rating move.
 */
export async function myNights(db: SqlDatabase, playerId: string, limit: number, withList: boolean) {
  const { results: sessions } = await db
    .prepare(
      `SELECT g.session_id, MAX(g.played_at) AS last FROM game_players gp JOIN games g ON g.id = gp.game_id
       JOIN club_sessions cs ON cs.id = g.session_id AND cs.kind = 'day' JOIN spaces s ON s.id = g.space_id AND s.deleted_at IS NULL
       WHERE gp.player_id = ?1 AND ${gameShownSql('g')}
       GROUP BY g.session_id ORDER BY last DESC LIMIT ?2`,
    )
    .bind(playerId, limit)
    .all<{ session_id: string; last: number }>();
  const out = [];
  for (const { session_id: sid } of sessions) {
    const s = await db
      .prepare('SELECT cs.id, cs.space_id, cs.day, cs.started_at, cs.ended_at, sp.name, sp.serial FROM club_sessions cs JOIN spaces sp ON sp.id = cs.space_id WHERE cs.id = ?1')
      .bind(sid)
      .first<{ id: string; space_id: string; day: string | null; started_at: number; ended_at: number | null; name: string; serial: number | null }>();
    if (!s) continue;
    const mine = (await nightPlayers(db, s.space_id, s.id, playerId))[0];
    if (!mine) continue;
    const night = {
      sessionId: s.id,
      club: { id: s.space_id, name: s.name, serial: formatSerial(s.serial) },
      day: s.day,
      startedAt: s.started_at,
      endedAt: s.ended_at,
      games: mine.games,
      wins: mine.wins,
      losses: mine.losses,
      racesWon: mine.racesWon,
      ratingBefore: mine.ratingBefore,
      ratingAfter: mine.ratingAfter,
      bestStreak: mine.bestStreak,
    };
    if (!withList) {
      out.push(night);
      continue;
    }
    const { results: games } = await db
      .prepare(
        `SELECT g.id, g.played_at, g.game_label, g.game_type, g.is_team, gp.won, gp.delta FROM games g
         JOIN game_players gp ON gp.game_id = g.id AND gp.player_id = ?2
         WHERE g.session_id = ?1 AND ${gameShownSql('g')} ORDER BY g.played_at, g.ord`,
      )
      .bind(s.id, playerId)
      .all<{ id: string; played_at: number; game_label: string | null; game_type: string | null; is_team: number; won: number; delta: number | null }>();
    const players = await playersOfGames(db, games.map((x) => x.id));
    const { results: rosterNames } = await db
      .prepare('SELECT player_id, name FROM club_players WHERE space_id = ?1 AND player_id IN (SELECT j.value FROM json_each(?2) AS j)')
      .bind(s.space_id, JSON.stringify([...new Set([...players.values()].flat().map((p) => p.player_id))]))
      .all<{ player_id: string; name: string }>();
    const nameNow = new Map(rosterNames.map((r) => [r.player_id, r.name]));
    out.push({
      ...night,
      list: games.map((x) => {
        const others = (players.get(x.id) ?? []).filter((p) => p.player_id !== playerId);
        const named = (p: { player_id: string; name: string }) => nameNow.get(p.player_id) ?? p.name;
        return {
          gameId: x.id,
          playedAt: x.played_at,
          gameLabel: x.game_label,
          gameType: x.game_type,
          won: x.won === 1,
          teammates: x.is_team === 1 ? others.filter((p) => p.won === x.won).map(named) : [],
          opponents: others.filter((p) => p.won !== x.won).map(named),
          delta: x.delta,
        };
      }),
    });
  }
  return out;
}
