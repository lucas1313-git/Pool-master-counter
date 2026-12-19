// Importing a local backup into the online database (docs/clubs-design.md "Importing a local backup"): the app
// uploads the parts of its backup file that hold players and games, in batches; the server parses what it needs
// (players with their contact details, games with their times, pool days) and STAGES them - a temporary Club that
// is never visible as a Club, only to whoever uploaded it. They see each imported player's candidates and the
// Clubs where those players already play together, then merge the games into one of their Clubs (with a player
// mapping: match or new) or keep them as a new Club. The games go in with their original dates, sessions by day,
// duplicates skipped; ratings are worked out again from the oldest of them. Staged rows expire after 14 days.
//
// What is read from a backup (js/app.js buildBackupPayload): `contacts` (name -> { email, phone, ... }),
// `state.gameHistory` (the live, not yet saved games), `playerStats` (name -> { sessions: [{ date, opponents?,
// games }] } - each game kept in its winner's and loser's logs; the winner's copy counts, as the app's own
// "recompute all ratings" does), `leagues` (their matches) and `state.players` (the roster's names). Nothing else
// leaves the device for this. An entry that doesn't pass the checks is skipped (and counted), never refused whole:
// old backups have old shapes.
import { Buffer } from 'node:buffer';
import { newId } from './crypto.ts';
import type { SqlDatabase, SqlStatement } from './db.ts';
import {
  cleanName,
  GAME_TYPE_BY_LABEL,
  isDay,
  own,
  LEAGUE_FORMATS,
  MAX_LEAGUE_RACKS,
  MAX_SIDE_PLAYERS,
  maxScore,
  maxTarget,
  nameKey,
  poolDay,
  rackBalls,
  softEmail,
  softPhone,
  tsToMs,
  UNITS,
} from './club-validate.ts';
import { gameWeight, leagueMatchWeight } from './rating.ts';
import { skeleton } from './name-lookalikes.ts';
import { GAME_TYPE_UNITS } from './club-validate.ts';
import type { PreparedGame } from './club-store.ts';
// (GAME_TYPE_UNITS: the weight of a game saved without its unit, as js/app.js ratingWeightFor works it out)
import type { Actor } from './space-store.ts';

const DAY = 24 * 60 * 60 * 1000;
export const IMPORT_TTL_MS = 14 * DAY;
/** A merged or discarded import's summary is kept this long (the uploader's list), then goes. */
export const IMPORT_SUMMARY_TTL_MS = 30 * DAY;
export const MAX_STAGED_IMPORTS_PER_USER = 3;
export const MAX_IMPORT_PLAYERS = 2_000;
export const MAX_IMPORT_GAMES = 50_000;
export const MAX_IMPORT_BATCHES = 400;
export const MAX_IMPORT_BYTES = 25 * 1024 * 1024;
/** One upload batch's body. */
export const MAX_IMPORT_BATCH_BODY_BYTES = 1024 * 1024;
/** The merge's body: the player mapping (up to MAX_IMPORT_PLAYERS entries). */
export const MAX_IMPORT_MERGE_BODY_BYTES = 256 * 1024;
/** Objects and arrays in one batch body, counted before parsing (a backup's games are small objects). */
export const MAX_IMPORT_BATCH_CONTAINERS = 200_000;
export const MAX_IMPORT_BATCH_DEPTH = 16;
/** What a staged row takes on top of its data (keys, the row, the primary-key index). */
const STAGED_ROW_OVERHEAD = 160;

export interface ParsedPlayer {
  key: string;
  name: string;
  email: string | null;
  phone: string | null;
  /** New games of this batch they're in. */
  games: number;
}

/** A parsed game, players by name key - what import_games.data holds. */
export interface ParsedGame {
  ts: number;
  w: string[];
  l: string[];
  type: string | null;
  label: string | null;
  unit: string | null;
  target: number | null;
  team: boolean;
  rot: boolean;
  race: string | null;
  raceTarget: number | null;
  wonRace: boolean;
  raceCount: number | null;
  mvp: string | null;
  dur: number | null;
  balls: number | null;
  gap: number | null;
  skunk: boolean;
  scores: Record<string, number> | null;
  day: string;
  league: { format: string; scoreA: number; scoreB: number } | null;
}

export interface ParsedBatch {
  players: Map<string, ParsedPlayer>;
  games: ParsedGame[];
  skipped: number;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const intIn = (v: unknown, min: number, max: number): number | null => (Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : null);
const numIn = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);
const code = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length > 0 && v.length <= max && /^[A-Za-z0-9._:-]+$/.test(v) ? v : null);

/**
 * Parses one upload batch (its fields are the backup's own: contacts, gameHistory, playerStats, leagues, roster).
 * `timeZone`: the device's, for the pool day of a game whose log didn't keep one. Pure - no database.
 */
export function parseImportBatch(body: Obj, now: number, timeZone: string): ParsedBatch {
  const players = new Map<string, ParsedPlayer>();
  const games = new Map<number, ParsedGame>();
  let skipped = 0;

  const player = (raw: unknown): string | null => {
    const name = cleanName(raw);
    if (name === null) return null;
    const key = nameKey(name);
    if (!players.has(key)) players.set(key, { key, name, email: null, phone: null, games: 0 });
    return key;
  };
  const names = (raw: unknown): string[] | null => {
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_SIDE_PLAYERS) return null;
    const keys: string[] = [];
    for (const n of raw) {
      const k = player(n);
      if (k === null) return null;
      if (!keys.includes(k)) keys.push(k);
    }
    return keys;
  };
  // One game entry, whoever's copy it is (the live history's, or a winner's log). `losersRaw`: its losing side.
  const game = (e: unknown, losersRaw: unknown, day: string | null): void => {
    if (!isObj(e)) {
      skipped += 1;
      return;
    }
    const ts = tsToMs(e.ts, now);
    const w = ts === null ? null : names(e.winnerNames);
    const l = w === null ? null : names(losersRaw);
    if (ts === null || w === null || l === null || w.some((k) => l.includes(k))) {
      skipped += 1;
      return;
    }
    if (games.has(ts)) return; // (the same game in two logs, or in the history and a log: once)
    const label = cleanName(e.gameLabel, 80);
    const type = code(e.gameType, 40) ?? (label ? own(GAME_TYPE_BY_LABEL, label.toLowerCase()) : null);
    const team = e.isTeam === true;
    const everyone = new Set([...w, ...l]);
    const unit = typeof e.unit === 'string' && (UNITS as readonly string[]).includes(e.unit) ? e.unit : null;
    // (2026-12-09, A14.2: what a real game can hold - an old backup's odd value is left out, never the whole game: a
    // target past 50 racks / 500 points, balls left past the rack, a score under 0 or past the target)
    const rawTarget = intIn(e.target, 1, 100_000);
    const target = rawTarget !== null && rawTarget <= maxTarget(unit, type) ? rawTarget : null;
    const scoreMax = maxScore(type, unit, target);
    let scores: Record<string, number> | null = null;
    if (isObj(e.scores)) {
      const kept: Array<[string, number]> = [];
      for (const [n, v] of Object.entries(e.scores)) {
        const k = cleanName(n) === null ? null : nameKey(cleanName(n)!);
        const s = numIn(v, 0, scoreMax);
        if (k !== null && s !== null && everyone.has(k) && !kept.some(([x]) => x === k)) kept.push([k, s]);
      }
      // (fromEntries defines own keys: a player called "__proto__" keeps their score instead of it vanishing into
      // the object's prototype)
      scores = kept.length ? Object.fromEntries(kept) : null;
    }
    const mvpName = cleanName(e.mvpName);
    const mvp = mvpName === null ? null : nameKey(mvpName);
    games.set(ts, {
      ts,
      w,
      l,
      type,
      label,
      unit,
      target,
      team,
      rot: team && e.rotatingTeams === true,
      race: code(e.raceId, 64),
      raceTarget: intIn(e.raceTarget, 1, 10_000),
      wonRace: e.wonRace === true,
      raceCount: intIn(e.raceCount, 0, 100_000),
      mvp: mvp !== null && everyone.has(mvp) ? mvp : null,
      dur: intIn(e.durationMs, 0, 7 * DAY),
      balls: intIn(e.ballsLeftOnTable, 0, rackBalls(type)),
      gap: numIn(e.pointsGapAtWin, 0, 100_000),
      skunk: e.skunk === true,
      scores,
      day: day ?? poolDay(ts, timeZone),
      league: null,
    });
  };

  if (body.contacts !== undefined) {
    if (!isObj(body.contacts)) skipped += 1;
    else {
      for (const [name, c] of Object.entries(body.contacts)) {
        const key = player(name);
        if (key === null || !isObj(c)) {
          skipped += 1;
          continue;
        }
        const p = players.get(key)!;
        p.email = p.email ?? softEmail(c.email);
        p.phone = p.phone ?? softPhone(c.phone);
      }
    }
  }
  if (body.roster !== undefined) {
    if (!Array.isArray(body.roster)) skipped += 1;
    else for (const n of body.roster) if (player(isObj(n) ? n.name : n) === null) skipped += 1;
  }
  if (body.gameHistory !== undefined) {
    if (!Array.isArray(body.gameHistory)) skipped += 1;
    else
      for (const e of body.gameHistory) {
        if (typeof e === 'string') continue; // (old summary lines, no game in them)
        game(e, isObj(e) ? e.opponentNames : null, null);
      }
  }
  if (body.playerStats !== undefined) {
    if (!isObj(body.playerStats)) skipped += 1;
    else
      for (const [name, entry] of Object.entries(body.playerStats)) {
        player(name);
        const sessions = isObj(entry) && Array.isArray(entry.sessions) ? entry.sessions : null;
        if (!sessions) {
          skipped += 1;
          continue;
        }
        for (const s of sessions) {
          if (!isObj(s) || !Array.isArray(s.games)) {
            skipped += 1;
            continue;
          }
          const day = isDay(s.date) ? s.date : null;
          for (const g of s.games) {
            // the winner's copy (the loser's has the winners as "opponents"); old logs keep opponents per session
            if (!isObj(g) || g.result !== 'won') continue;
            game(g, Array.isArray(g.opponentNames) ? g.opponentNames : s.opponents, day);
          }
        }
      }
  }
  if (body.leagues !== undefined) {
    if (!Array.isArray(body.leagues)) skipped += 1;
    else
      for (const league of body.leagues) {
        if (!isObj(league) || !Array.isArray(league.matches)) {
          skipped += 1;
          continue;
        }
        const format = typeof league.format === 'string' && (LEAGUE_FORMATS as readonly string[]).includes(league.format) ? league.format : 'other';
        for (const m of league.matches) {
          if (!isObj(m)) {
            skipped += 1;
            continue;
          }
          const ts = tsToMs(m.ts, now);
          const a = player(m.playerA);
          const b = player(m.playerB);
          const winner = player(m.winner);
          const scoreA = intIn(m.scoreA, 0, 10_000);
          const scoreB = intIn(m.scoreB, 0, 10_000);
          // (a league match of more than 200 racks in all is made up: skipped, counted - 2026-12-09, A14.2)
          if (ts === null || a === null || b === null || a === b || winner === null || (winner !== a && winner !== b) || scoreA === null || scoreB === null || scoreA + scoreB > MAX_LEAGUE_RACKS) {
            skipped += 1;
            continue;
          }
          if (games.has(ts)) continue;
          const loser = winner === a ? b : a;
          games.set(ts, {
            ts,
            w: [winner],
            l: [loser],
            type: 'league',
            label: null,
            unit: null,
            target: null,
            team: false,
            rot: false,
            race: null,
            raceTarget: null,
            wonRace: false,
            raceCount: null,
            mvp: null,
            dur: null,
            balls: null,
            gap: null,
            skunk: false,
            scores: null,
            day: poolDay(ts, timeZone),
            league: { format, scoreA, scoreB },
          });
        }
      }
  }
  return { players, games: [...games.values()], skipped };
}

// ---- staging ---------------------------------------------------------------------------------

export interface ImportRow {
  id: string;
  uploaded_by: string;
  label: string | null;
  time_zone: string;
  status: 'uploading' | 'merged' | 'discarded';
  batches: number;
  staged_bytes: number;
  skipped: number;
  target_space_id: string | null;
  result: string | null;
  created_at: number;
  expires_at: number;
  merged_at: number | null;
}

const IMPORT_COLUMNS = 'id, uploaded_by, label, time_zone, status, batches, staged_bytes, skipped, target_space_id, result, created_at, expires_at, merged_at';

export async function createImport(db: SqlDatabase, input: { userId: string; label: string | null; timeZone: string; now: number }): Promise<string | null> {
  const id = newId();
  const r = await db
    .prepare(
      `INSERT INTO imports (id, uploaded_by, label, time_zone, status, created_at, expires_at)
       SELECT ?1, ?2, ?3, ?4, 'uploading', ?5, ?6
       WHERE (SELECT COUNT(*) FROM imports WHERE uploaded_by = ?2 AND status = 'uploading' AND expires_at > ?5) < ?7`,
    )
    .bind(id, input.userId, input.label, input.timeZone, input.now, input.now + IMPORT_TTL_MS, MAX_STAGED_IMPORTS_PER_USER)
    .run();
  return r.meta.changes >= 1 ? id : null;
}

/** An import of this user's (only theirs: anyone else's answers as unknown). */
export async function myImport(db: SqlDatabase, importId: string, userId: string): Promise<ImportRow | null> {
  return db.prepare(`SELECT ${IMPORT_COLUMNS} FROM imports WHERE id = ?1 AND uploaded_by = ?2`).bind(importId, userId).first<ImportRow>();
}

export async function myImports(db: SqlDatabase, userId: string): Promise<ImportRow[]> {
  const { results } = await db
    .prepare(`SELECT ${IMPORT_COLUMNS} FROM imports WHERE uploaded_by = ?1 ORDER BY created_at DESC, id LIMIT 50`)
    .bind(userId)
    .all<ImportRow>();
  return results;
}

export async function importCounts(db: SqlDatabase, importId: string): Promise<{ players: number; games: number; first: number | null; last: number | null }> {
  const players = await db.prepare('SELECT COUNT(*) AS n FROM import_players WHERE import_id = ?1').bind(importId).first<{ n: number }>();
  const games = await db
    .prepare('SELECT COUNT(*) AS n, MIN(ts_ms) AS first, MAX(ts_ms) AS last FROM import_games WHERE import_id = ?1')
    .bind(importId)
    .first<{ n: number; first: number | null; last: number | null }>();
  return { players: players?.n ?? 0, games: games?.n ?? 0, first: games?.first ?? null, last: games?.last ?? null };
}

/** Bytes waiting in staged imports, everyone's together (they count against SPACES_TOTAL_BYTES while staged). */
export async function stagedBytesTotal(db: SqlDatabase, now: number): Promise<number> {
  const row = await db
    .prepare("SELECT COALESCE(SUM(staged_bytes), 0) AS n FROM imports WHERE status = 'uploading' AND expires_at > ?1")
    .bind(now)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export type StageOutcome =
  | { kind: 'ok'; newGames: number; players: number; skipped: number; bytes: number }
  | { kind: 'too_many_players' }
  | { kind: 'too_many_games' }
  | { kind: 'too_big' }
  | { kind: 'too_many_batches' }
  | { kind: 'gone' };

/**
 * Stages one parsed batch into an import of this user's (still uploading): its new games (a time already staged is
 * the same game), its players (contact details fill in what was missing; game counts add up). One transaction; the
 * import's limits checked first (and the import re-checked as still theirs and uploading in each statement).
 */
export async function stageBatch(db: SqlDatabase, input: { importId: string; userId: string; batch: ParsedBatch; now: number }): Promise<StageOutcome> {
  const { importId, userId, batch, now } = input;
  const imp = await myImport(db, importId, userId);
  if (!imp || imp.status !== 'uploading' || imp.expires_at <= now) return { kind: 'gone' };
  if (imp.batches >= MAX_IMPORT_BATCHES) return { kind: 'too_many_batches' };
  const { results: known } = await db
    .prepare('SELECT ts_ms FROM import_games WHERE import_id = ?1 AND ts_ms IN (SELECT j.value FROM json_each(?2) AS j)')
    .bind(importId, JSON.stringify(batch.games.map((g) => g.ts)))
    .all<{ ts_ms: number }>();
  const seen = new Set(known.map((k) => k.ts_ms));
  const fresh = batch.games.filter((g) => !seen.has(g.ts));
  for (const g of fresh) for (const k of [...g.w, ...g.l]) batch.players.get(k)!.games += 1;
  const counts = await importCounts(db, importId);
  if (counts.games + fresh.length > MAX_IMPORT_GAMES) return { kind: 'too_many_games' };
  const { results: knownPlayers } = await db
    .prepare('SELECT name_key FROM import_players WHERE import_id = ?1 AND name_key IN (SELECT j.value FROM json_each(?2) AS j)')
    .bind(importId, JSON.stringify([...batch.players.keys()]))
    .all<{ name_key: string }>();
  if (counts.players + batch.players.size - knownPlayers.length > MAX_IMPORT_PLAYERS) return { kind: 'too_many_players' };
  const rows = fresh.map((g) => ({ ts: g.ts, data: JSON.stringify(g) }));
  const players = [...batch.players.values()];
  // (UTF-8 bytes, as they sit on disk - security review 2026-12-07: counted in UTF-16 units, names in Chinese or
  // emoji took two to three times what was counted; a player's name is stored, and its key twice: row and index)
  const utf8 = (text: string | null) => (text === null ? 0 : Buffer.byteLength(text, 'utf8'));
  const bytes =
    rows.reduce((sum, r) => sum + utf8(r.data) + STAGED_ROW_OVERHEAD, 0) +
    players.reduce((sum, p) => sum + utf8(p.name) + 2 * utf8(p.key) + utf8(p.email) + utf8(p.phone) + STAGED_ROW_OVERHEAD, 0);
  if (imp.staged_bytes + bytes > MAX_IMPORT_BYTES) return { kind: 'too_big' };
  const mine = `EXISTS (SELECT 1 FROM imports i WHERE i.id = ?1 AND i.uploaded_by = ?2 AND i.status = 'uploading')`;
  const statements: SqlStatement[] = [];
  for (let i = 0; i < rows.length; i += 500) {
    statements.push(
      db
        .prepare(
          `INSERT INTO import_games (import_id, ts_ms, data)
           SELECT ?1, json_extract(j.value, '$.ts'), json_extract(j.value, '$.data') FROM json_each(?3) AS j WHERE ${mine}
           ON CONFLICT (import_id, ts_ms) DO NOTHING`,
        )
        .bind(importId, userId, JSON.stringify(rows.slice(i, i + 500))),
    );
  }
  for (let i = 0; i < players.length; i += 500) {
    statements.push(
      db
        .prepare(
          `INSERT INTO import_players (import_id, name_key, name, email_norm, phone_norm, games)
           SELECT ?1, json_extract(j.value, '$.key'), json_extract(j.value, '$.name'), json_extract(j.value, '$.email'),
             json_extract(j.value, '$.phone'), json_extract(j.value, '$.games')
           FROM json_each(?3) AS j WHERE ${mine}
           ON CONFLICT (import_id, name_key) DO UPDATE SET
             email_norm = COALESCE(import_players.email_norm, excluded.email_norm),
             phone_norm = COALESCE(import_players.phone_norm, excluded.phone_norm),
             games = import_players.games + excluded.games`,
        )
        .bind(importId, userId, JSON.stringify(players.slice(i, i + 500))),
    );
  }
  statements.push(
    db
      .prepare(
        `UPDATE imports SET batches = batches + 1, staged_bytes = staged_bytes + ?3, skipped = skipped + ?4
         WHERE id = ?1 AND uploaded_by = ?2 AND status = 'uploading'`,
      )
      .bind(importId, userId, bytes, batch.skipped),
  );
  await db.batch(statements);
  return { kind: 'ok', newGames: fresh.length, players: players.length, skipped: batch.skipped, bytes };
}

export interface ImportPlayerRow {
  name_key: string;
  name: string;
  email_norm: string | null;
  phone_norm: string | null;
  games: number;
  auto_checked: number;
  auto_player_id: string | null;
  mapped_player_id: string | null;
}

export async function importPlayers(db: SqlDatabase, importId: string): Promise<ImportPlayerRow[]> {
  const { results } = await db
    .prepare(
      `SELECT name_key, name, email_norm, phone_norm, games, auto_checked, auto_player_id, mapped_player_id FROM import_players
       WHERE import_id = ?1 ORDER BY name_key LIMIT ?2`,
    )
    .bind(importId, MAX_IMPORT_PLAYERS + 50)
    .all<ImportPlayerRow>();
  return results;
}

/**
 * Looks up the automatic matches of the imported players that have an email AND a phone and weren't looked up yet -
 * once each, and only if `allow(n)` says the uploader's daily allowance of such lookups covers all n of them (an
 * import must not be a way to try thousands of address-and-number pairs: the roster's own add counts each try too).
 * The ones past the allowance wait for the next call. Stored, so the suggestions and the merge read the same.
 */
export async function checkAutoMatches(db: SqlDatabase, importId: string, allow: (n: number) => Promise<boolean>): Promise<void> {
  const { results } = await db
    .prepare(
      `SELECT name_key, email_norm, phone_norm FROM import_players
       WHERE import_id = ?1 AND auto_checked = 0 AND email_norm IS NOT NULL AND phone_norm IS NOT NULL LIMIT ?2`,
    )
    .bind(importId, MAX_IMPORT_PLAYERS + 50)
    .all<{ name_key: string; email_norm: string; phone_norm: string }>();
  if (results.length === 0 || !(await allow(results.length))) return;
  const found = await bulkFullMatches(db, results.map((r) => ({ key: r.name_key, email: r.email_norm, phone: r.phone_norm })));
  const rows = results.map((r) => ({ k: r.name_key, p: found.get(r.name_key) ?? null }));
  for (let i = 0; i < rows.length; i += 500) {
    await db
      .prepare(
        `UPDATE import_players SET auto_checked = 1, auto_player_id = json_extract(j.value, '$.p')
         FROM json_each(?2) AS j WHERE import_players.import_id = ?1 AND import_players.name_key = json_extract(j.value, '$.k')`,
      )
      .bind(importId, JSON.stringify(rows.slice(i, i + 500)))
      .run();
  }
}

export async function discardImport(db: SqlDatabase, importId: string, userId: string, now: number): Promise<boolean> {
  const [r] = await db.batch([
    db
      .prepare("UPDATE imports SET status = 'discarded', staged_bytes = 0, merged_at = ?3 WHERE id = ?1 AND uploaded_by = ?2 AND status = 'uploading'")
      .bind(importId, userId, now),
    db.prepare("DELETE FROM import_games WHERE import_id = ?1 AND EXISTS (SELECT 1 FROM imports WHERE id = ?1 AND status = 'discarded')").bind(importId),
    db.prepare("DELETE FROM import_players WHERE import_id = ?1 AND EXISTS (SELECT 1 FROM imports WHERE id = ?1 AND status = 'discarded')").bind(importId),
  ]);
  return (r as { meta: { changes: number } }).meta.changes >= 1;
}

// ---- suggestions -----------------------------------------------------------------------------

export interface VisibleRosterRow {
  player_id: string;
  space_id: string;
  space_name: string;
  serial: number | null;
  name: string;
  name_key: string;
  active: number;
  display_name: string;
  email_norm: string | null;
  phone_norm: string | null;
}

/**
 * Every roster place in the live Clubs this user owns or manages (what their import's candidates come from) - places
 * the players hold only: one waiting for approval, declined or left shows nothing of them (2026-12-09).
 */
export async function managedRosters(db: SqlDatabase, userId: string): Promise<VisibleRosterRow[]> {
  const { results } = await db
    .prepare(
      `SELECT cp.player_id, cp.space_id, s.name AS space_name, s.serial, cp.name, cp.name_key, cp.active, p.display_name, p.email_norm, p.phone_norm
       FROM space_members m JOIN spaces s ON s.id = m.space_id AND s.deleted_at IS NULL
       JOIN club_players cp ON cp.space_id = m.space_id AND cp.pending_since IS NULL AND cp.left_at IS NULL
       JOIN players p ON p.id = cp.player_id AND p.merged_into IS NULL
       WHERE m.user_id = ?1 AND m.role IN ('owner', 'manager')
       ORDER BY s.created_at, s.id, cp.name_key LIMIT 20000`,
    )
    .bind(userId)
    .all<VisibleRosterRow>();
  return results;
}

/**
 * The automatic matches (the email AND the phone, nothing contradicting - src/club-store.ts fullContactMatch) of
 * many imported players at once: name key -> player id.
 */
export async function bulkFullMatches(db: SqlDatabase, people: Array<{ key: string; email: string; phone: string }>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < people.length; i += 200) {
    const chunk = people.slice(i, i + 200);
    const emails = JSON.stringify([...new Set(chunk.map((p) => p.email))]);
    const { results } = await db
      .prepare(
        `SELECT p.id AS id, p.email_norm AS email_norm, p.phone_norm AS phone_norm, p.created_at AS created_at, u.email AS account_email, u.phone AS account_phone
         FROM players p LEFT JOIN users u ON u.id = p.user_id AND u.email_verified_at IS NOT NULL
         WHERE p.merged_into IS NULL AND p.email_norm IN (SELECT j.value FROM json_each(?1) AS j)
         UNION
         SELECT p.id AS id, p.email_norm AS email_norm, p.phone_norm AS phone_norm, p.created_at AS created_at, u.email AS account_email, u.phone AS account_phone
         FROM users u JOIN players p ON p.user_id = u.id
         WHERE u.email IN (SELECT j.value FROM json_each(?1) AS j) AND u.email_verified_at IS NOT NULL AND p.merged_into IS NULL
         ORDER BY created_at, id`,
      )
      .bind(emails)
      .all<{ id: string; email_norm: string | null; phone_norm: string | null; account_email: string | null; account_phone: string | null }>();
    for (const person of chunk) {
      for (const r of results) {
        const known = [r.email_norm, r.account_email].filter((x): x is string => x !== null).map((x) => x.toLowerCase());
        const phones = [r.phone_norm, r.account_phone].filter((x): x is string => x !== null);
        if (known.length && phones.length && known.every((e) => e === person.email) && phones.every((p) => p === person.phone)) {
          out.set(person.key, r.id);
          break;
        }
      }
    }
  }
  return out;
}

// ---- the merge -------------------------------------------------------------------------------

/** A staged game as a Club game: players mapped (name key -> player id, the name they have in the target Club). */
export function preparedFromStaged(
  data: ParsedGame,
  map: Map<string, { id: string; name: string }>,
): PreparedGame | 'unmapped' | 'same_player' {
  const ids = (keys: string[]) => keys.map((k) => map.get(k));
  const w = ids(data.w);
  const l = ids(data.l);
  if (w.some((x) => !x) || l.some((x) => !x)) return 'unmapped';
  const winners = w.map((x) => x!);
  const losers = l.map((x) => x!);
  const all = new Set([...winners.map((x) => x.id), ...losers.map((x) => x.id)]);
  if (all.size !== winners.length + losers.length) return 'same_player'; // (two imported names mapped to one player, who played themselves)
  const scores = data.scores ?? {};
  const byId = (k: string) => map.get(k)?.id ?? null;
  const details: Record<string, unknown> = {};
  if (data.scores) {
    const s: Record<string, number> = {};
    for (const [k, v] of Object.entries(data.scores)) {
      const id = byId(k);
      if (id) s[id] = v;
    }
    if (Object.keys(s).length) details.scores = s;
  }
  if (data.league) details.league = data.league;
  const weight = data.league
    ? leagueMatchWeight(data.league.format, data.league.scoreA, data.league.scoreB)
    : gameWeight(data.type ?? '', data.target, data.unit, data.type ? own(GAME_TYPE_UNITS, data.type) : null);
  return {
    id: newId(),
    clientId: null,
    sessionId: null,
    day: data.day,
    playedAt: data.ts,
    gameType: data.type,
    gameLabel: data.label,
    unit: data.unit,
    target: data.target,
    isTeam: data.team,
    rotating: data.rot,
    raceId: data.race,
    raceTarget: data.raceTarget,
    wonRace: data.wonRace,
    raceCount: data.raceCount,
    mvpId: data.mvp ? byId(data.mvp) : null,
    durationMs: data.dur,
    ballsLeft: data.balls,
    pointsGap: data.gap,
    skunk: data.skunk,
    weight,
    details: Object.keys(details).length ? JSON.stringify(details) : null,
    players: [
      ...data.w.map((k) => ({ id: map.get(k)!.id, won: true, name: map.get(k)!.name, score: own(scores, k) })),
      ...data.l.map((k) => ({ id: map.get(k)!.id, won: false, name: map.get(k)!.name, score: own(scores, k) })),
    ],
  };
}

/** Staged games, oldest first, a page at a time (by time). */
export async function stagedGames(db: SqlDatabase, importId: string, afterTs: number, limit: number): Promise<ParsedGame[]> {
  const { results } = await db
    .prepare('SELECT data FROM import_games WHERE import_id = ?1 AND ts_ms > ?2 ORDER BY ts_ms LIMIT ?3')
    .bind(importId, afterTs, limit)
    .all<{ data: string }>();
  return results.map((r) => JSON.parse(r.data) as ParsedGame);
}

/**
 * The players the merge decided on, in one transaction: the new ones made (with the imported contact details), each
 * imported player's mapping kept (a retried merge reuses it), and everyone put on the target Club's roster (a
 * player already there keeps their name there). Owner, manager or super manager of a live target: checked in SQL.
 * A roster row with `pending`: a player of Clubs the uploader doesn't manage (their automatic match) - their place
 * ⏳ waits for approval, as when they're added one by one (2026-12-09).
 */
export async function applyPlayerMapping(
  db: SqlDatabase,
  input: {
    importId: string;
    spaceId: string;
    actor: Actor;
    now: number;
    created: Array<{ key: string; id: string; name: string; email: string | null; phone: string | null }>;
    mapped: Array<{ key: string; id: string }>;
    roster: Array<{ id: string; name: string; nameKey: string; pending?: boolean }>;
  },
): Promise<boolean> {
  const { importId, spaceId, actor, now } = input;
  const sm = actor.siteManager ? 1 : 0;
  const allowed = `EXISTS (SELECT 1 FROM spaces lv WHERE lv.id = ?2 AND lv.deleted_at IS NULL)
    AND (?3 = 1 OR EXISTS (SELECT 1 FROM space_members au WHERE au.space_id = ?2 AND au.user_id = ?4 AND au.role IN ('owner', 'manager')))`;
  const statements: SqlStatement[] = [];
  for (let i = 0; i < input.created.length; i += 300) {
    statements.push(
      db
        .prepare(
          `INSERT INTO players (id, display_name, name_key, user_id, email_norm, phone_norm, created_by, created_at, updated_at, name_skel)
           SELECT json_extract(j.value, '$.id'), json_extract(j.value, '$.name'), json_extract(j.value, '$.nameKey'), NULL,
             json_extract(j.value, '$.email'), json_extract(j.value, '$.phone'), ?4, ?5, ?5, json_extract(j.value, '$.skel')
           FROM json_each(?1) AS j WHERE ${allowed}`,
        )
        // (🔤 each name's skeleton with it - migration 0016)
        .bind(JSON.stringify(input.created.slice(i, i + 300).map((c) => ({ ...c, nameKey: nameKey(c.name), skel: skeleton(c.name) }))), spaceId, sm, actor.userId, now),
    );
  }
  const mapping = [...input.created.map((c) => ({ key: c.key, id: c.id })), ...input.mapped];
  for (let i = 0; i < mapping.length; i += 300) {
    statements.push(
      db
        .prepare(
          `UPDATE import_players SET mapped_player_id = json_extract(j.value, '$.id')
           FROM json_each(?1) AS j
           WHERE import_players.import_id = ?5 AND import_players.name_key = json_extract(j.value, '$.key') AND ${allowed}`,
        )
        .bind(JSON.stringify(mapping.slice(i, i + 300)), spaceId, sm, actor.userId, importId),
    );
  }
  for (let i = 0; i < input.roster.length; i += 300) {
    statements.push(
      db
        .prepare(
          `INSERT INTO club_players (space_id, player_id, name, name_key, active, added_by, added_at, updated_at, pending_since, pending_by, name_skel)
           SELECT ?2, json_extract(j.value, '$.id'), json_extract(j.value, '$.name'), json_extract(j.value, '$.nameKey'), 1, ?4, ?5, ?5,
             CASE WHEN json_extract(j.value, '$.pending') = 1 THEN ?5 END, CASE WHEN json_extract(j.value, '$.pending') = 1 THEN ?4 END,
             json_extract(j.value, '$.skel')
           FROM json_each(?1) AS j WHERE ${allowed}
             AND EXISTS (SELECT 1 FROM players p WHERE p.id = json_extract(j.value, '$.id') AND p.merged_into IS NULL)
           ON CONFLICT (space_id, player_id) DO UPDATE SET active = 1, updated_at = excluded.updated_at,
             pending_since = CASE WHEN ?3 = 0 AND (club_players.declined_at IS NOT NULL OR club_players.left_at IS NOT NULL)
                                  THEN COALESCE(club_players.pending_since, excluded.updated_at) ELSE club_players.pending_since END,
             pending_by = CASE WHEN ?3 = 0 AND (club_players.declined_at IS NOT NULL OR club_players.left_at IS NOT NULL) THEN excluded.added_by ELSE club_players.pending_by END,
             declined_at = NULL`,
        )
        .bind(JSON.stringify(input.roster.slice(i, i + 300).map((r) => ({ ...r, pending: r.pending ? 1 : 0, skel: skeleton(r.name) }))), spaceId, sm, actor.userId, now),
    );
  }
  if (statements.length === 0) return true;
  await db.batch(statements);
  const ok = await db.prepare(`SELECT ${allowed} AS ok`).bind(null, spaceId, sm, actor.userId).first<{ ok: number }>();
  return !!ok?.ok;
}

/** The import is done: staged rows go, the summary stays a while (the uploader's list). */
export async function finishImport(db: SqlDatabase, input: { importId: string; userId: string; spaceId: string; result: Record<string, unknown>; now: number }): Promise<void> {
  await db.batch([
    db
      .prepare(
        `UPDATE imports SET status = 'merged', staged_bytes = 0, target_space_id = ?3, result = ?4, merged_at = ?5
         WHERE id = ?1 AND uploaded_by = ?2 AND status = 'uploading'`,
      )
      .bind(input.importId, input.userId, input.spaceId, JSON.stringify(input.result), input.now),
    db.prepare('DELETE FROM import_games WHERE import_id = ?1').bind(input.importId),
  ]);
}

/**
 * Backups merged into a Club since `since` whose games counted at once (not ⏳ held for its owner) - `except` aside (a
 * retried merge's own import). A10 (2026-12-09): "1 backup merge a day into a counted Club without owner review".
 */
export async function ownMergesSince(db: SqlDatabase, spaceId: string, since: number, except: string): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM imports
       WHERE target_space_id = ?1 AND status = 'merged' AND merged_at > ?2 AND id <> ?3 AND COALESCE(json_extract(result, '$.heldForOwner'), 0) = 0`,
    )
    .bind(spaceId, since, except)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function setImportTarget(db: SqlDatabase, importId: string, userId: string, spaceId: string): Promise<void> {
  await db
    .prepare("UPDATE imports SET target_space_id = ?3 WHERE id = ?1 AND uploaded_by = ?2 AND status = 'uploading'")
    .bind(importId, userId, spaceId)
    .run();
}

/** Daily: staged imports past their 14 days go (with their rows); finished ones' summaries after 30 days. */
export function importCleanupStatements(db: SqlDatabase, now: number): SqlStatement[] {
  return [
    db
      .prepare("DELETE FROM imports WHERE (status = 'uploading' AND expires_at <= ?1) OR (status <> 'uploading' AND COALESCE(merged_at, created_at) <= ?2)")
      .bind(now, now - IMPORT_SUMMARY_TTL_MS),
  ];
}
