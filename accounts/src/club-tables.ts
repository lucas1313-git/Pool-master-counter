// 🎱 Virtual tables (2026-12-09, the owner: "if 2 players start a game in the same club, they should not be able to use
// the same players, they will get a virtual new pool table, so clubs could have multiple tables but not share active
// players"; and the signed-in night test's C1: two tables and two managers collided on one live board). The SQL and
// the routes (the contract: docs/clubs-api.md "Tables"; the schema: migrations/0017_club_tables.sql). Mounted by
// src/clubs.ts (registerClubRoutes):
//   GET  /spaces/:spaceId/tables?device=                     the Club's live tables: number, scorer, who's Playing
//   POST /spaces/:spaceId/tables                             this device's table: the one it scores, else a new one
//   POST /spaces/:spaceId/tables/:tableId/seats              the scorer's board: who is Playing at it now (its heartbeat)
//   POST /spaces/:spaceId/tables/:tableId/take-over          "Take over from Gus?": this device scores it from now on
//   POST /spaces/:spaceId/tables/:tableId/end                🌙 End night on its board, or a manager's "Close this table"
//   POST /spaces/:spaceId/tables/:tableId/players/:playerId/free   a manager's "Free this player"
//
// What a table is: each board (device) playing for a Club gets its own - "Table 1", "Table 2"... - the lowest number
// free among the Club's live tables, when it starts its first game that night. Its scorer (the device, and the account
// signed in on it) owns its board: another device opening it watches, takes it over, or starts another table. A player
// Playing at one table can't be made Playing at another (Standby players are free); they're freed when benched or taken
// off at that table, when that table ends its night (🌙 End night, or 5 a.m. where it's played), or once it has gone 30
// minutes without a rack. A recorded game names its table (games.table_id) and is refused when one of its players was
// Playing at another table when it was played (src/clubs.ts POST /spaces/:id/games: 409 player_at_other_table).
//
// Who: owners, managers and 🎱 game starters run tables (the 'games' permission); players only read the list (no scorer
// names: an account's name isn't theirs to read). A manager (the 'write' permission) closes a table or frees a player.
// The rules of spaces.ts hold: nothing about who may do what comes from a body; what the caller can't see answers 404;
// each write re-checks the caller's role in its own SQL (authority()).
import type { Hono } from 'hono';
import type { AppEnv, Ctx } from './app.ts';
import type { ClubTools } from './clubs.ts';
import { authority, live, sm } from './club-store.ts';
import { cleanTimeZone, poolDay } from './club-validate.ts';
import { isId, newId } from './crypto.ts';
import type { SqlDatabase, SqlStatement } from './db.ts';
import { ApiError, forbidden, invalidInput, notFound } from './errors.ts';
import type { JsonObject } from './validate.ts';

/** A seat whose table has gone this long without a rack no longer holds its player (the owner's "30 minutes"). */
export const TABLE_IDLE_MS = 30 * 60 * 1000;
/** Live tables in one Club at once (a big hall has 30). */
export const MAX_LIVE_TABLES = 50;
/** Players a board says are Playing at once (a team game of 8 against 8 is 16). */
const MAX_SEATED = 32;
/** The two rules a recorded game is checked by for a rack scored twice (C1.2): the same players this close in time... */
export const DUPLICATE_WINDOW_MS = 5_000;
/** ...or the same race and rack number - looked for among the Club's games this close to it (a race is one night). */
const RACE_WINDOW_MS = 12 * 60 * 60 * 1000;
const DEVICE_RE = /^[A-Za-z0-9]{8,24}$/;
const DEVICE_KINDS = ['phone', 'tablet', 'computer'] as const;
type DeviceKind = (typeof DEVICE_KINDS)[number];

export interface TableRow {
  id: string;
  space_id: string;
  number: number;
  day: string;
  time_zone: string | null;
  device_key: string;
  device_kind: DeviceKind | null;
  scorer_id: string | null;
  scorer_since: number;
  started_by: string | null;
  started_at: number;
  last_seen_at: number;
  ended_at: number | null;
  ended_by: string | null;
  end_reason: string | null;
  /** its last rack (a game recorded at it), any time */
  last_rack_at: number | null;
}

const TABLE_COLUMNS = `t.id, t.space_id, t.number, t.day, t.time_zone, t.device_key, t.device_kind, t.scorer_id, t.scorer_since,
  t.started_by, t.started_at, t.last_seen_at, t.ended_at, t.ended_by, t.end_reason,
  (SELECT MAX(lr.played_at) FROM games lr WHERE lr.table_id = t.id) AS last_rack_at`;

/**
 * SQL true when the seat `s` (at the table `t`) holds its player at the moment `at` (an SQL expression): seated by
 * then, not freed by then, its table not ended by then, and that table's last rack up to then - or the seat itself -
 * less than 30 minutes before. Used for "now" (seating) and for a game's own time (a game sent late from a device's
 * outbox is checked against who was where when it was played, never against where they are since).
 */
export function liveSeatSql(s: string, t: string, at: string): string {
  return `(${s}.seated_at <= ${at} AND (${s}.freed_at IS NULL OR ${s}.freed_at > ${at}) AND (${t}.ended_at IS NULL OR ${t}.ended_at > ${at})
    AND ${at} < MAX(${s}.seated_at, COALESCE((SELECT MAX(ig.played_at) FROM games ig WHERE ig.table_id = ${t}.id AND ig.played_at <= ${at}), 0)) + ${TABLE_IDLE_MS})`;
}

export async function findTable(db: SqlDatabase, spaceId: string, tableId: string): Promise<TableRow | null> {
  return db.prepare(`SELECT ${TABLE_COLUMNS} FROM club_tables t WHERE t.id = ?1 AND t.space_id = ?2`).bind(tableId, spaceId).first<TableRow>();
}

export async function liveTables(db: SqlDatabase, spaceId: string): Promise<TableRow[]> {
  const { results } = await db.prepare(`SELECT ${TABLE_COLUMNS} FROM club_tables t WHERE t.space_id = ?1 AND t.ended_at IS NULL ORDER BY t.number`).bind(spaceId).all<TableRow>();
  return results;
}

/** The live table this device scores in the Club, if any. */
async function deviceTable(db: SqlDatabase, spaceId: string, device: string): Promise<TableRow | null> {
  return db.prepare(`SELECT ${TABLE_COLUMNS} FROM club_tables t WHERE t.space_id = ?1 AND t.device_key = ?2 AND t.ended_at IS NULL`).bind(spaceId, device).first<TableRow>();
}

/** A table ends, its players freed with it (one batch; only while it's live). */
function endStatements(db: SqlDatabase, tableId: string, now: number, by: string | null, reason: 'night' | 'closed' | 'day' | 'moved'): SqlStatement[] {
  return [
    db.prepare('UPDATE club_tables SET ended_at = ?2, ended_by = ?3, end_reason = ?4 WHERE id = ?1 AND ended_at IS NULL').bind(tableId, now, by, reason),
    db.prepare("UPDATE club_table_seats SET freed_at = ?2, freed_by = ?3, freed_why = 'ended' WHERE table_id = ?1 AND freed_at IS NULL").bind(tableId, now, by),
  ];
}

/**
 * The Club's tables whose night is over end ('day'): their pool day - 5 a.m. to 5 a.m. in the time zone their device
 * sent, worked out here - isn't today's there any more. Asked whenever the Club's tables are read or changed (nothing
 * runs at 5 a.m. by itself), so a table left on overnight never holds its number or its players into the next night.
 */
export async function endOverdueTables(db: SqlDatabase, spaceId: string, now: number): Promise<void> {
  const overdue = (await liveTables(db, spaceId)).filter((t) => poolDay(now, t.time_zone ?? 'UTC') !== t.day);
  if (overdue.length) await db.batch(overdue.flatMap((t) => endStatements(db, t.id, now, null, 'day')));
}

export interface SeatRow {
  table_id: string;
  player_id: string;
  seated_at: number;
  name: string | null;
}

/** Who each live table holds now (its live seats), with their names in this Club. */
async function seatsNow(db: SqlDatabase, spaceId: string, now: number): Promise<SeatRow[]> {
  const { results } = await db
    .prepare(
      `SELECT s.table_id, s.player_id, MIN(s.seated_at) AS seated_at, cp.name FROM club_table_seats s
       JOIN club_tables t ON t.id = s.table_id
       LEFT JOIN club_players cp ON cp.space_id = s.space_id AND cp.player_id = s.player_id
       WHERE s.space_id = ?1 AND t.ended_at IS NULL AND ${liveSeatSql('s', 't', '?2')}
       GROUP BY s.table_id, s.player_id ORDER BY seated_at`,
    )
    .bind(spaceId, now)
    .all<SeatRow>();
  return results;
}

export interface Claim {
  player_id: string;
  table_id: string;
  number: number;
  scorer_id: string | null;
  device_kind: DeviceKind | null;
  name: string | null;
}

/**
 * The players of `playerIds` held at a table of the Club other than `tableId` at the moment `at` - the seats a board
 * may not take (now), or a game may not have (when it was played). One per player.
 */
export async function claimsElsewhere(db: SqlDatabase, spaceId: string, tableId: string | null, playerIds: string[], at: number): Promise<Claim[]> {
  if (!playerIds.length) return [];
  const { results } = await db
    .prepare(
      `SELECT s.player_id, t.id AS table_id, t.number, t.scorer_id, t.device_kind, cp.name FROM club_table_seats s
       JOIN club_tables t ON t.id = s.table_id
       LEFT JOIN club_players cp ON cp.space_id = s.space_id AND cp.player_id = s.player_id
       WHERE s.space_id = ?1 AND s.player_id IN (SELECT j.value FROM json_each(?2) AS j) AND (?3 IS NULL OR s.table_id <> ?3)
         AND ${liveSeatSql('s', 't', '?4')}
       ORDER BY s.seated_at DESC`,
    )
    .bind(spaceId, JSON.stringify(playerIds), tableId, at)
    .all<Claim>();
  const seen = new Set<string>();
  return results.filter((r) => (seen.has(r.player_id) ? false : (seen.add(r.player_id), true)));
}

/**
 * "🎱 Gus is scoring this table": a member's name as the Club knows them - the scoreboard name linked to their membership
 * here, else their account's name when they set one (never the start of their email: game starters read this). Null:
 * no name to say ("another device").
 */
export async function scorerNames(db: SqlDatabase, spaceId: string, userIds: Array<string | null>): Promise<Map<string, string>> {
  const wanted = [...new Set(userIds.filter((x): x is string => typeof x === 'string'))];
  const out = new Map<string, string>();
  if (!wanted.length) return out;
  const { results } = await db
    .prepare(
      `SELECT u.id, (SELECT l.player_name FROM space_player_links l WHERE l.space_id = ?1 AND l.user_id = u.id ORDER BY l.created_at LIMIT 1) AS board_name, u.name
       FROM users u WHERE u.id IN (SELECT j.value FROM json_each(?2) AS j)`,
    )
    .bind(spaceId, JSON.stringify(wanted))
    .all<{ id: string; board_name: string | null; name: string | null }>();
  for (const r of results) {
    const name = (r.board_name && r.board_name.trim()) || (r.name && r.name.trim()) || '';
    if (name) out.set(r.id, name);
  }
  return out;
}

/** "Ann is playing at Table 1 (Kim's tablet)": each refused player, the table holding them and who scores it. */
async function claimsJson(db: SqlDatabase, spaceId: string, claims: Claim[], seesScorers: boolean) {
  const names = seesScorers ? await scorerNames(db, spaceId, claims.map((c) => c.scorer_id)) : new Map<string, string>();
  return claims.map((c) => ({
    playerId: c.player_id,
    name: c.name,
    table: { id: c.table_id, number: c.number, scorer: c.scorer_id && names.has(c.scorer_id) ? { name: names.get(c.scorer_id)! } : null, device: c.device_kind },
  }));
}

/** The 409 for players held at another table (seating them now, or a game that has them). */
export async function playerAtOtherTable(db: SqlDatabase, spaceId: string, claims: Claim[], message: string): Promise<ApiError> {
  return new ApiError(409, 'player_at_other_table', message, { details: { players: await claimsJson(db, spaceId, claims, true) } });
}

/**
 * SQL (over `dg`, a game already in the Club) true when it is the same rack scored on another device (C1.2, the signed-in
 * night test: two devices on one live board scored Tony's rack twice): not taken back, sent by another device (its
 * client id's device part differs - a device's own racks never collide: an undo's take-back goes ahead of its new
 * rack), with the same players (whoever won: two taps of one rack can name different winners), and either the same
 * race and rack number, or the same session within 5 seconds. (The same race and rack number with other players is
 * another rack - two tables that still shared one board -, never refused. A game sent without a client id - a script,
 * not a board: the app always sends one - says no device, and isn't checked.) The game being stored is given as SQL
 * expressions (a row of json_each in insertGames, bound values in sameRackElsewhere).
 */
export function sameRackSql(e: { space: string; at: string; device: string; race: string; rack: string; session: string; players: string }): string {
  return `dg.space_id = ${e.space} AND dg.voided_at IS NULL
      AND ${e.device} IS NOT NULL
      AND (dg.client_id IS NULL OR instr(dg.client_id, ':') = 0 OR substr(dg.client_id, 1, instr(dg.client_id, ':') - 1) <> ${e.device})
      AND ((${e.race} IS NOT NULL AND ${e.rack} IS NOT NULL AND dg.played_at BETWEEN ${e.at} - ${RACE_WINDOW_MS} AND ${e.at} + ${RACE_WINDOW_MS}
            AND dg.race_id = ${e.race} AND dg.rack_no = ${e.rack})
        OR (dg.played_at BETWEEN ${e.at} - ${DUPLICATE_WINDOW_MS} AND ${e.at} + ${DUPLICATE_WINDOW_MS} AND dg.session_id IS ${e.session}))
      AND (SELECT COUNT(*) FROM game_players dp WHERE dp.game_id = dg.id) = json_array_length(${e.players})
      AND NOT EXISTS (SELECT 1 FROM json_each(${e.players}) AS pj
                      WHERE NOT EXISTS (SELECT 1 FROM game_players dq WHERE dq.game_id = dg.id AND dq.player_id = pj.value))`;
}

/** The device part of a game's client id ("<device>:<ts>" - js/app.js clubQueueGame), or null. */
export function clientDevice(clientId: string | null): string | null {
  if (!clientId) return null;
  const i = clientId.indexOf(':');
  return i > 0 ? clientId.slice(0, i) : null;
}

/** The stored game a rack refused as a duplicate is (C1.2): its id - the device that lost undoes its own rack. */
export async function sameRackElsewhere(
  db: SqlDatabase,
  input: { spaceId: string; playedAt: number; clientId: string | null; raceId: string | null; rackNo: number | null; sessionId: string | null; players: string[] },
): Promise<string | null> {
  const where = sameRackSql({ space: '?1', at: '?2', device: '?3', race: '?4', rack: '?5', session: '?6', players: '?7' });
  const row = await db
    .prepare(`SELECT dg.id FROM games dg WHERE ${where} ORDER BY dg.played_at LIMIT 1`)
    .bind(input.spaceId, input.playedAt, clientDevice(input.clientId), input.raceId, input.rackNo, input.sessionId, JSON.stringify(input.players))
    .first<{ id: string }>();
  return row?.id ?? null;
}

// ---- the routes ------------------------------------------------------------------------------

export function registerTableRoutes(app: Hono<AppEnv, any, any>, t: ClubTools): void {
  const { h } = t;
  const db = (c: Ctx) => h.deps(c).db;
  const param = (c: Ctx, name: string) => c.req.param(name) as string | undefined;
  // (a board's traffic - opening its table, its seats, its heartbeat - goes with the games it records)
  const boardLimits = (c: Ctx, userId: string) => h.limit(c, ['clubGameIp', h.ipSubject(c)], ['clubGameUser', userId]);

  function readDevice(body: JsonObject, required: boolean): string | null {
    const v = body.device;
    if (v === undefined || v === null) {
      if (required) throw invalidInput('device', 'device is this device\'s own id (8-24 letters and digits).');
      return null;
    }
    if (typeof v !== 'string' || !DEVICE_RE.test(v)) throw invalidInput('device', 'device is this device\'s own id (8-24 letters and digits).');
    return v;
  }
  function readKind(body: JsonObject): DeviceKind | null {
    const v = body.kind;
    if (v === undefined || v === null) return null;
    if (typeof v !== 'string' || !(DEVICE_KINDS as readonly string[]).includes(v)) throw invalidInput('kind', `kind is one of: ${DEVICE_KINDS.join(', ')}.`);
    return v as DeviceKind;
  }

  /**
   * Tables as answered: for each, who scores it - their name for those who run tables (owner, managers, game starters,
   * super managers), never for players -, since when, on what kind of device, whether it's this device's (`mine`), and
   * who is Playing at it now.
   */
  async function tablesJson(c: Ctx, a: Awaited<ReturnType<ClubTools['access']>>, rows: TableRow[], device: string | null) {
    const now = h.deps(c).now();
    const runs = t.can(a, 'games');
    const names = runs ? await scorerNames(db(c), a.space.id, rows.map((r) => r.scorer_id)) : new Map<string, string>();
    const seats = rows.some((r) => r.ended_at === null) ? await seatsNow(db(c), a.space.id, now) : [];
    return rows.map((r) => ({
      id: r.id,
      number: r.number,
      day: r.day,
      startedAt: r.started_at,
      lastSeenAt: r.last_seen_at,
      lastRackAt: r.last_rack_at,
      endedAt: r.ended_at,
      endReason: r.end_reason,
      scorer: runs && r.scorer_id ? { userId: r.scorer_id, name: names.get(r.scorer_id) ?? null } : null,
      scorerSince: r.scorer_since,
      device: r.device_kind,
      mine: device !== null && r.device_key === device && r.ended_at === null,
      players: r.ended_at === null ? seats.filter((s) => s.table_id === r.id).map((s) => ({ playerId: s.player_id, name: s.name, seatedAt: s.seated_at })) : [],
    }));
  }
  async function oneTable(c: Ctx, a: Awaited<ReturnType<ClubTools['access']>>, tableId: string, device: string | null) {
    const row = await findTable(db(c), a.space.id, tableId);
    if (!row) throw t.raced();
    return (await tablesJson(c, a, [row], device))[0]!;
  }
  /** The table in the path - a table of this Club, or 404. */
  async function tableTarget(c: Ctx, spaceId: string): Promise<TableRow> {
    const id = param(c, 'tableId');
    const row = isId(id) ? await findTable(db(c), spaceId, id) : null;
    if (!row) throw notFound('table');
    return row;
  }
  function notScorer(table: unknown, ended: boolean): ApiError {
    return new ApiError(
      409,
      'not_scorer',
      ended ? 'This table has ended: open a table again to score.' : 'Another device scores this table now: watch it, take it over, or start another table.',
      { details: { table, ended } },
    );
  }

  // GET /spaces/:spaceId/tables?device= - the Club's live tables, Table 1 first: { tables: [table], idleMs }. Members
  // (who scores each one: for those who run tables). `device`: this device's own id - its table says `mine`.
  app.get('/spaces/:spaceId/tables', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'read');
    const raw = c.req.query('device');
    const device = raw !== undefined && DEVICE_RE.test(raw) ? raw : null;
    const d = h.deps(c);
    await endOverdueTables(d.db, a.space.id, d.now());
    return c.json({ tables: await tablesJson(c, a, await liveTables(d.db, a.space.id), device), idleMs: TABLE_IDLE_MS });
  });

  // POST /spaces/:spaceId/tables { device, timeZone?, kind? } - this device's table tonight: the live one it scores
  // (200 { table, created: false } - the account signed in on it scores it now), else a new one with the lowest number
  // free among the Club's live tables (201 { table, created: true }). Owners, managers and game starters. 409
  // limit_reached: 50 live tables.
  app.post('/spaces/:spaceId/tables', async (c) => {
    const who = await t.signedIn(c);
    await boardLimits(c, who.user.id);
    const a = await t.access(c, who);
    t.need(a, 'games');
    const body = await t.input(c, ['device', 'timeZone', 'kind']);
    const device = readDevice(body, true)!;
    const kind = readKind(body);
    if (body.timeZone !== undefined && body.timeZone !== null && typeof body.timeZone !== 'string') throw invalidInput('timeZone', 'timeZone is an IANA time zone, e.g. "America/Toronto".');
    const tz = cleanTimeZone(body.timeZone);
    const d = h.deps(c);
    await endOverdueTables(d.db, a.space.id, d.now());
    const mine = await deviceTable(d.db, a.space.id, device);
    if (mine) {
      await d.db
        .prepare(
          `UPDATE club_tables SET scorer_id = ?3, scorer_since = CASE WHEN scorer_id IS ?3 THEN scorer_since ELSE ?4 END, last_seen_at = ?4,
             device_kind = COALESCE(?5, device_kind)
           WHERE id = ?1 AND space_id = ?2 AND ended_at IS NULL AND ${authority(2, 3, 6, ['owner', 'manager', 'starter'])}`,
        )
        .bind(mine.id, a.space.id, who.user.id, d.now(), kind, sm(a.actor))
        .run();
      return c.json({ table: await oneTable(c, a, mine.id, device), created: false }, 200);
    }
    const id = newId();
    const day = poolDay(d.now(), tz ?? 'UTC');
    // (the lowest number free; two devices asking at once can't both have it - the unique index - so the loser asks again)
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await d.db
          .prepare(
            `INSERT INTO club_tables (id, space_id, number, day, time_zone, device_key, device_kind, scorer_id, scorer_since, started_by, started_at, last_seen_at)
             SELECT ?1, ?2,
               (SELECT MIN(n) FROM (SELECT 1 AS n UNION ALL SELECT number + 1 FROM club_tables WHERE space_id = ?2 AND ended_at IS NULL)
                WHERE n NOT IN (SELECT number FROM club_tables WHERE space_id = ?2 AND ended_at IS NULL)),
               ?3, ?4, ?5, ?6, ?7, ?8, ?7, ?8, ?8
             WHERE ${live(2)} AND ${authority(2, 7, 9, ['owner', 'manager', 'starter'])}
               AND (SELECT COUNT(*) FROM club_tables WHERE space_id = ?2 AND ended_at IS NULL) < ${MAX_LIVE_TABLES}
               AND NOT EXISTS (SELECT 1 FROM club_tables WHERE space_id = ?2 AND device_key = ?5 AND ended_at IS NULL)`,
          )
          .bind(id, a.space.id, day, tz, device, kind, who.user.id, d.now(), sm(a.actor))
          .run();
        break;
      } catch (err) {
        if (!(err instanceof Error && /UNIQUE constraint failed/i.test(err.message)) || attempt === 3) throw err;
      }
    }
    if (await findTable(d.db, a.space.id, id)) return c.json({ table: await oneTable(c, a, id, device), created: true }, 201);
    // (not written: the device got a table meanwhile - another tab -, the Club is full of tables, or the role changed)
    const raced = await deviceTable(d.db, a.space.id, device);
    if (raced) return c.json({ table: await oneTable(c, a, raced.id, device), created: false }, 200);
    t.need(await t.access(c, who), 'games');
    if ((await liveTables(d.db, a.space.id)).length >= MAX_LIVE_TABLES) throw t.limitReached(`A Club has at most ${MAX_LIVE_TABLES} tables live at once.`);
    throw t.raced();
  });

  // POST /spaces/:spaceId/tables/:tableId/seats { device, playerIds } - the scorer's board says who is Playing at its
  // table now (all of them; Standby players aren't seated): those no longer in the list are freed, those new to it
  // seated - unless one is Playing at another table (409 player_at_other_table { players: [{ playerId, name, table: {
  // id, number, scorer, device } }] }: nothing changed - the board puts them back on Standby and says "Ann is playing at
  // Table 1 (Kim's tablet)"). Also the board's heartbeat (the table's last_seen_at). 200 { table }. 409 not_scorer {
  // table, ended }: another device took it over (this one watches from now on), or it ended.
  app.post('/spaces/:spaceId/tables/:tableId/seats', async (c) => {
    const who = await t.signedIn(c);
    await boardLimits(c, who.user.id);
    const a = await t.access(c, who);
    t.need(a, 'games');
    const body = await t.input(c, ['device', 'playerIds']);
    const device = readDevice(body, true)!;
    if (!Array.isArray(body.playerIds) || body.playerIds.length > MAX_SEATED) throw invalidInput('playerIds', `playerIds lists the players Playing at the table (at most ${MAX_SEATED}).`);
    const ids: string[] = [];
    body.playerIds.forEach((v, i) => {
      if (typeof v !== 'string' || !isId(v)) throw invalidInput(`playerIds[${i}]`, 'Not a player id.');
      if (!ids.includes(v)) ids.push(v);
    });
    const d = h.deps(c);
    const now = d.now();
    await endOverdueTables(d.db, a.space.id, now);
    const table = await tableTarget(c, a.space.id);
    if (table.ended_at !== null || table.device_key !== device) throw notScorer((await tablesJson(c, a, [table], device))[0], table.ended_at !== null);
    // (every one on this Club's roster - active or not, as a game's players)
    if (ids.length) {
      const { results } = await d.db
        .prepare('SELECT player_id FROM club_players WHERE space_id = ?1 AND player_id IN (SELECT j.value FROM json_each(?2) AS j)')
        .bind(a.space.id, JSON.stringify(ids))
        .all<{ player_id: string }>();
      const onRoster = new Set(results.map((r) => r.player_id));
      const off = ids.findIndex((id) => !onRoster.has(id));
      if (off !== -1) throw invalidInput(`playerIds[${off}]`, "That player isn't on this Club's roster.");
    }
    const { results: held } = await d.db
      .prepare('SELECT DISTINCT player_id FROM club_table_seats WHERE table_id = ?1 AND freed_at IS NULL')
      .bind(table.id)
      .all<{ player_id: string }>();
    const already = new Set(held.map((r) => r.player_id));
    const fresh = ids.filter((id) => !already.has(id));
    const claims = await claimsElsewhere(d.db, a.space.id, table.id, fresh, now);
    if (claims.length) throw await playerAtOtherTable(d.db, a.space.id, claims, claims.length === 1 ? 'That player is Playing at another table.' : 'Those players are Playing at other tables.');
    // (written only while this device still scores the table, in the caller's role now)
    const scoring = `EXISTS (SELECT 1 FROM club_tables st WHERE st.id = ?1 AND st.space_id = ?2 AND st.device_key = ?3 AND st.ended_at IS NULL)
      AND ${authority(2, 4, 5, ['owner', 'manager', 'starter'])}`;
    const statements: SqlStatement[] = [
      // (benched or taken off at this table: free)
      d.db
        .prepare(
          `UPDATE club_table_seats SET freed_at = ?6, freed_by = ?4, freed_why = 'bench'
           WHERE table_id = ?1 AND freed_at IS NULL AND player_id NOT IN (SELECT j.value FROM json_each(?7) AS j) AND ${scoring}`,
        )
        .bind(table.id, a.space.id, device, who.user.id, sm(a.actor), now, JSON.stringify(ids)),
      // (a seat elsewhere that no longer held them - its table quiet for 30 minutes: let go for good, so that table's
      // next rack doesn't bring it back)
      d.db
        .prepare(
          `UPDATE club_table_seats SET freed_at = ?6, freed_by = ?4, freed_why = 'moved'
           WHERE space_id = ?2 AND table_id <> ?1 AND freed_at IS NULL AND player_id IN (SELECT j.value FROM json_each(?7) AS j) AND ${scoring}`,
        )
        .bind(table.id, a.space.id, device, who.user.id, sm(a.actor), now, JSON.stringify(fresh)),
      d.db
        .prepare(
          `INSERT INTO club_table_seats (table_id, space_id, player_id, seated_at, seated_by)
           SELECT ?1, ?2, j.value, ?6, ?4 FROM json_each(?7) AS j
           WHERE ${scoring}
             AND NOT EXISTS (SELECT 1 FROM club_table_seats os JOIN club_tables ot ON ot.id = os.table_id
                             WHERE os.space_id = ?2 AND os.player_id = j.value AND os.table_id <> ?1 AND ${liveSeatSql('os', 'ot', '?6')})`,
        )
        .bind(table.id, a.space.id, device, who.user.id, sm(a.actor), now, JSON.stringify(fresh)),
      d.db
        .prepare(`UPDATE club_tables SET last_seen_at = ?6, scorer_id = ?4, scorer_since = CASE WHEN scorer_id IS ?4 THEN scorer_since ELSE ?6 END WHERE id = ?1 AND ${scoring}`)
        .bind(table.id, a.space.id, device, who.user.id, sm(a.actor), now),
    ];
    await d.db.batch(statements);
    const after = await findTable(d.db, a.space.id, table.id);
    if (!after || after.ended_at !== null || after.device_key !== device) {
      t.need(await t.access(c, who), 'games');
      throw notScorer(after ? (await tablesJson(c, a, [after], device))[0] : null, !after || after.ended_at !== null);
    }
    // (seated elsewhere at the same moment - the guarded insert left them out: said like any other)
    const late = await claimsElsewhere(d.db, a.space.id, table.id, fresh, now);
    if (late.length) throw await playerAtOtherTable(d.db, a.space.id, late, 'That player is Playing at another table.');
    return c.json({ table: (await tablesJson(c, a, [after], device))[0] });
  });

  // POST /spaces/:spaceId/tables/:tableId/take-over { device, kind? } - "Take over from Gus?": this device (and this
  // account) scores the table from now on; Gus's device watches from its next sync (its seats answer 409 not_scorer).
  // A live table this device scored before ends ('moved' - one board, one table). 200 { table }. 404: no such live table.
  app.post('/spaces/:spaceId/tables/:tableId/take-over', async (c) => {
    const who = await t.signedIn(c);
    await boardLimits(c, who.user.id);
    const a = await t.access(c, who);
    t.need(a, 'games');
    const body = await t.input(c, ['device', 'kind']);
    const device = readDevice(body, true)!;
    const kind = readKind(body);
    const d = h.deps(c);
    const now = d.now();
    await endOverdueTables(d.db, a.space.id, now);
    const table = await tableTarget(c, a.space.id);
    if (table.ended_at !== null) throw notFound('table');
    if (table.device_key === device) return c.json({ table: await oneTable(c, a, table.id, device) });
    const before = await deviceTable(d.db, a.space.id, device);
    const statements: SqlStatement[] = before ? endStatements(d.db, before.id, now, who.user.id, 'moved') : [];
    statements.push(
      d.db
        .prepare(
          `UPDATE club_tables SET device_key = ?3, device_kind = ?4, scorer_id = ?5, scorer_since = ?6, last_seen_at = ?6
           WHERE id = ?1 AND space_id = ?2 AND ended_at IS NULL AND ${authority(2, 5, 7, ['owner', 'manager', 'starter'])}`,
        )
        .bind(table.id, a.space.id, device, kind, who.user.id, now, sm(a.actor)),
    );
    await d.db.batch(statements);
    const after = await findTable(d.db, a.space.id, table.id);
    if (!after || after.device_key !== device) {
      t.need(await t.access(c, who), 'games');
      throw notFound('table');
    }
    await t.audit(c, { type: 'table_taken_over', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: t.viaSiteManager(a, 'games'), detail: `table:${table.id}` });
    return c.json({ table: (await tablesJson(c, a, [after], device))[0] });
  });

  // POST /spaces/:spaceId/tables/:tableId/end { device? } - the table's night is over, its players free: 🌙 End night on
  // the board scoring it (`device`: that board's), or a manager's "Close this table" on /manage (owner, managers, super
  // managers - any table of the Club). 200 { table } (one already ended: as it is). 403: neither its board nor a manager.
  app.post('/spaces/:spaceId/tables/:tableId/end', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'games');
    const body = await t.input(c, ['device']);
    const device = readDevice(body, false);
    const d = h.deps(c);
    const table = await tableTarget(c, a.space.id);
    if (table.ended_at !== null) return c.json({ table: (await tablesJson(c, a, [table], device))[0] });
    const ownBoard = device !== null && table.device_key === device;
    if (!ownBoard && !t.can(a, 'write')) throw forbidden('Only the device scoring this table, or a manager, can end it.');
    const roles = ownBoard ? (['owner', 'manager', 'starter'] as const) : (['owner', 'manager'] as const);
    const now = d.now();
    // (in the caller's role now - its board's account, or a manager - checked in the statement; its seats freed in the
    // same batch only once it did end)
    await d.db.batch([
      d.db
        .prepare(
          `UPDATE club_tables SET ended_at = ?3, ended_by = ?4, end_reason = ?5
           WHERE id = ?1 AND space_id = ?2 AND ended_at IS NULL AND ${authority(2, 4, 6, roles)}`,
        )
        .bind(table.id, a.space.id, now, who.user.id, ownBoard ? 'night' : 'closed', sm(a.actor)),
      d.db
        .prepare(
          `UPDATE club_table_seats SET freed_at = ?2, freed_by = ?3, freed_why = 'ended'
           WHERE table_id = ?1 AND freed_at IS NULL AND EXISTS (SELECT 1 FROM club_tables et WHERE et.id = ?1 AND et.ended_at = ?2 AND et.ended_by IS ?3)`,
        )
        .bind(table.id, now, who.user.id),
    ]);
    const after = await findTable(d.db, a.space.id, table.id);
    if (!after || after.ended_at === null) {
      t.need(await t.access(c, who), 'games');
      throw forbidden();
    }
    if (!ownBoard) await t.audit(c, { type: 'table_closed', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: t.viaSiteManager(a, 'write'), detail: `table:${table.id}` });
    return c.json({ table: await oneTable(c, a, table.id, device) });
  });

  // POST /spaces/:spaceId/tables/:tableId/players/:playerId/free {} - a manager's "Free this player" (/manage › Tables
  // now): Playing at that table no longer - another table may seat them. Their board, if it still has them Playing,
  // seats them again at its next sync unless another table has them by then (that board then puts them on Standby).
  // Owner, managers, super managers. 200 { table }. 404: not held at that table.
  app.post('/spaces/:spaceId/tables/:tableId/players/:playerId/free', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'write');
    await t.input(c, []);
    const d = h.deps(c);
    const table = await tableTarget(c, a.space.id);
    const playerId = param(c, 'playerId');
    if (!isId(playerId)) throw notFound('player');
    const r = await d.db
      .prepare(
        `UPDATE club_table_seats SET freed_at = ?4, freed_by = ?5, freed_why = 'manager'
         WHERE table_id = ?1 AND space_id = ?2 AND player_id = ?3 AND freed_at IS NULL AND ${authority(2, 5, 6, ['owner', 'manager'])}`,
      )
      .bind(table.id, a.space.id, playerId, d.now(), who.user.id, sm(a.actor))
      .run();
    const changed = (r as { meta?: { changes?: number } }).meta?.changes ?? 0;
    if (!changed) {
      t.need(await t.access(c, who), 'write');
      throw notFound('player');
    }
    await t.audit(c, { type: 'table_player_freed', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: t.viaSiteManager(a, 'write'), targetPlayerId: playerId, detail: `table:${table.id}` });
    return c.json({ table: await oneTable(c, a, table.id, null) });
  });
}

