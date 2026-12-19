// Input checks for Clubs part 2 (players, sessions, games, imports): every field is read here, by name, before
// anything is stored - a body's unexpected fields are refused (allowOnly), never copied. The game record's shape
// is the contract's "game record" (docs/clubs-api.md); what the app keeps with a game beyond what the server
// needs goes into `details`, checked field by field and kept small.
import { invalidInput } from './errors.ts';
import { isId } from './crypto.ts';
import { rating } from './rating.ts';
// (CONTROL, NAME_INVISIBLE: the characters validate.ts refuses in names)
import { allowOnly, CONTROL, NAME_INVISIBLE, readEmail, readPhone, MAX_PLAYER_NAME_LENGTH, type JsonObject } from './validate.ts';

/**
 * A table's own entry for a key that came from a request or a backup - never an inherited one: a backup's player
 * named "__proto__" or "constructor", or a game labelled "toString", read Object.prototype's members through a
 * plain lookup (security review 2026-12-07: they were stored as a game type "{}" and a score "{}").
 */
export function own<T>(table: Readonly<Record<string, T>>, key: string): T | null {
  return Object.hasOwn(table, key) ? (table[key] as T) : null;
}

/** A player's name folded the way the app folds names ("Bob" = "bob" = "  bob "): js/lib/rating.js nameKey. */
export function nameKey(name: string): string {
  return rating.nameKey(name);
}

/** A name as stored (NFC, trimmed, inner spaces collapsed) if it passes the name rules, else null. */
export function cleanName(raw: unknown, max = MAX_PLAYER_NAME_LENGTH): string | null {
  if (typeof raw !== 'string' || raw.length > max * 8) return null;
  const name = raw.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (name === '' || [...name].length > max || CONTROL.test(name) || NAME_INVISIBLE.test(name)) return null;
  return name;
}

/** An email or phone as the account checks take it: normalised, or null when absent or not valid. */
export function optionalEmail(body: JsonObject, field: string): string | null {
  const raw = body[field];
  if (raw === undefined || raw === null || raw === '') return null;
  return readEmail(body, field);
}

export function optionalPhone(body: JsonObject, field: string): string | null {
  const raw = body[field];
  if (raw === undefined || raw === null || raw === '') return null;
  return readPhone(body, field);
}

/** The same, never refusing: an imported contact that doesn't pass is simply left out. */
export function softEmail(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  try {
    return readEmail({ e: raw }, 'e');
  } catch {
    return null;
  }
}

export function softPhone(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  try {
    return readPhone({ p: raw }, 'p');
  } catch {
    return null;
  }
}

// ---- small readers ---------------------------------------------------------------------------

export function optionalInt(body: JsonObject, field: string, min: number, max: number): number | null {
  const v = body[field];
  if (v === undefined || v === null) return null;
  if (!Number.isSafeInteger(v) || (v as number) < min || (v as number) > max) {
    throw invalidInput(field, `${field} must be a whole number from ${min} to ${max}.`);
  }
  return v as number;
}

export function optionalNumber(body: JsonObject, field: string, min: number, max: number): number | null {
  const v = body[field];
  if (v === undefined || v === null) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw invalidInput(field, `${field} must be a number from ${min} to ${max}.`);
  return v;
}

export function optionalBool(body: JsonObject, field: string): boolean | null {
  const v = body[field];
  if (v === undefined || v === null) return null;
  if (typeof v !== 'boolean') throw invalidInput(field, `${field} must be true or false.`);
  return v;
}

export function optionalText(body: JsonObject, field: string, max: number): string | null {
  const v = body[field];
  if (v === undefined || v === null) return null;
  const s = cleanName(v, max);
  if (s === null) throw invalidInput(field, `${field} is 1-${max} characters of plain text.`);
  return s;
}

/** A code-like string (a game type, a client id, a race id): letters, digits and . _ : - only. */
const CODE = /^[A-Za-z0-9._:-]+$/;
export function optionalCode(body: JsonObject, field: string, max: number): string | null {
  const v = body[field];
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string' || v.length === 0 || v.length > max || !CODE.test(v)) {
    throw invalidInput(field, `${field} is 1-${max} characters of letters, digits and . _ : - only.`);
  }
  return v;
}

export function optionalId(body: JsonObject, field: string): string | null {
  const v = body[field];
  if (v === undefined || v === null) return null;
  if (!isId(v)) throw invalidInput(field, `${field} is not a valid id.`);
  return v;
}

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** A pool day as the device names it: YYYY-MM-DD, a real date. */
export function isDay(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const m = DAY_RE.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === v && Number(m[1]) >= 2000 && Number(m[1]) <= 2100;
}

export function optionalDay(body: JsonObject, field: string): string | null {
  const v = body[field];
  if (v === undefined || v === null) return null;
  if (!isDay(v)) throw invalidInput(field, `${field} is a date as YYYY-MM-DD.`);
  return v;
}

// A game's time, as the app keeps it (ts: ISO 8601 from toISOString, UTC). The earliest and latest accepted.
const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
export const EARLIEST_GAME_MS = Date.UTC(2000, 0, 1);
/**
 * How far ahead of the server's clock a game may be dated: a device's clock a little fast (2026-12-09, the signed-in
 * night test: it was a day, and games dated tomorrow sat at the top of everything). Backups too (src/club-import.ts):
 * a staged game further ahead is skipped.
 */
export const FUTURE_SLACK_MS = 10 * 60 * 1000;

/** The game time in ms from an app ts, or null when it isn't one (or is before 2000, or more than 10 minutes ahead of now). */
export function tsToMs(v: unknown, now: number): number | null {
  if (typeof v !== 'string' || !TS_RE.test(v)) return null;
  const ms = Date.parse(v);
  if (!Number.isSafeInteger(ms) || ms < EARLIEST_GAME_MS || ms > now + FUTURE_SLACK_MS) return null;
  return ms;
}

/** The game time as the rating replay and the answers give it: toISOString (fixed width, so text order = time order). */
export function msToTs(ms: number): string {
  return new Date(ms).toISOString();
}

// ---- pool days -------------------------------------------------------------------------------

/** 5 a.m. to 5 a.m. local time (js/lib/pool-day.js). */
export const POOL_DAY_START_HOUR = 5;

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
    formatters.set(timeZone, f);
  }
  return f;
}

/** An IANA time zone this runtime knows ("Europe/Paris", "UTC"), or null. */
export function cleanTimeZone(v: unknown): string | null {
  if (typeof v !== 'string' || v.length === 0 || v.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(v)) return null;
  try {
    formatter(v).format(0);
    return v;
  } catch {
    return null;
  }
}

/** The pool day a moment belongs to in a time zone: its local date, the hours before 5 a.m. counting as the day before. */
export function poolDay(ms: number, timeZone: string): string {
  const parts = formatter(timeZone).formatToParts(new Date(ms - POOL_DAY_START_HOUR * 60 * 60 * 1000));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

// ---- the game record -------------------------------------------------------------------------

/** The app's game types and their usual unit (js/app.js DEFAULT_GAME_TYPES): the weight of a game saved without its unit. */
export const GAME_TYPE_UNITS: Readonly<Record<string, string>> = {
  '8ball': 'rack',
  '8ballrotation': 'rack',
  '8ballpunishment': 'rack',
  '8ballreversed': 'rack',
  '9ball': 'rack',
  '9ball38': 'points',
  '10ball': 'rack',
  '15ballrotation': 'points',
  straight: 'points',
  onepocket: 'balls',
  custom: 'points',
  snooker: 'points',
};

/** Game labels of the built-in types, for backups whose old games kept only the label. */
export const GAME_TYPE_BY_LABEL: Readonly<Record<string, string>> = {
  '8-ball': '8ball',
  '8 ball rotation': '8ballrotation',
  '8 ball punishment': '8ballpunishment',
  'reversed 8-ball': '8ballreversed',
  '9-ball': '9ball',
  '38 points 9-ball': '9ball38',
  '10-ball': '10ball',
  '15 ball rotation': '15ballrotation',
  'straight pool': 'straight',
  'one pocket': 'onepocket',
  custom: 'custom',
  snooker: 'snooker',
};

export const UNITS = ['rack', 'points', 'balls'] as const;

// ---- what a real game can hold (2026-12-09, A14.2 - the signed-in night test's made-up games: 99 balls left on a
// 9-ball table, races to 100,000, league matches of 10,000 racks) ----

/** A game type's rack: a win's balls left can't be more - 9-ball 9, 10-ball 10, 8-ball, straight pool and the rest 15. */
export function rackBalls(gameType: string | null): number {
  if (gameType === '9ball' || gameType === '9ball38') return 9;
  if (gameType === '10ball') return 10;
  return 15;
}
export const MAX_TARGET_RACKS = 50;
export const MAX_TARGET_POINTS = 500;
/** A league match's racks in all (scoreA + scoreB). */
export const MAX_LEAGUE_RACKS = 200;
/** A score when the game has no target. */
export const MAX_SCORE_NO_TARGET = 1000;

/** The unit a game is counted in: its own, else its type's usual one (null: unknown - a custom type). */
function unitOf(unit: string | null, gameType: string | null): string | null {
  return unit ?? (gameType ? own(GAME_TYPE_UNITS, gameType) : null);
}

/** A target's ceiling by its unit: 50 racks, or 500 points (or balls). */
export function maxTarget(unit: string | null, gameType: string | null): number {
  return unitOf(unit, gameType) === 'rack' ? MAX_TARGET_RACKS : MAX_TARGET_POINTS;
}

/**
 * A player's score's ceiling: the target (the racks of a race - a rack's balls at least, the score of a one-rack game
 * being its balls), a rack's balls more in points or balls (the last shot can pass it: the 9 in 38-point 9-ball is
 * worth two), 1000 with no target. Never below 0 (a points game's fouls can take a score under 0 on the board: the app
 * sends 0 - js/app.js clubGameBody).
 */
export function maxScore(gameType: string | null, unit: string | null, target: number | null): number {
  if (target === null) return MAX_SCORE_NO_TARGET;
  return unitOf(unit, gameType) === 'rack' ? Math.max(target, rackBalls(gameType)) : target + rackBalls(gameType);
}

export const MAX_SIDE_PLAYERS = 16;
export const MAX_DETAILS_BYTES = 4096;
export const LEAGUE_FORMATS = ['apa9ball', 'apa8ball', 'races', 'other'] as const;

/** A finished game as recorded (validated): players by id - the route checks they're on the Club's roster. */
export interface GameInput {
  clientId: string | null;
  sessionId: string | null;
  day: string | null;
  playedAt: number;
  gameType: string;
  gameLabel: string | null;
  unit: string | null;
  target: number | null;
  winners: string[];
  losers: string[];
  isTeam: boolean;
  rotatingTeams: boolean;
  raceId: string | null;
  raceTarget: number | null;
  wonRace: boolean;
  raceCount: number | null;
  mvpId: string | null;
  durationMs: number | null;
  ballsLeftOnTable: number | null;
  pointsGapAtWin: number | null;
  skunk: boolean;
  /** A league match (rated by its racks: js/lib/rating.js leagueMatchWeight). */
  league: { format: string; scoreA: number; scoreB: number } | null;
  details: Record<string, unknown> | null;
  /** The device's IANA time zone (its pool day, for a take-back on the same day - 2026-12-09). */
  timeZone: string | null;
  /** 🎱 The virtual table it was played at (src/club-tables.ts - 2026-12-09), and its rack number in its race (1, 2, 3...). */
  tableId: string | null;
  rackNo: number | null;
}

const GAME_FIELDS = [
  'clientId',
  'sessionId',
  'day',
  'ts',
  'gameType',
  'gameLabel',
  'unit',
  'target',
  'winners',
  'losers',
  'isTeam',
  'rotatingTeams',
  'raceId',
  'raceTarget',
  'wonRace',
  'raceCount',
  'mvpId',
  'durationMs',
  'ballsLeftOnTable',
  'pointsGapAtWin',
  'skunk',
  'league',
  'details',
  'timeZone',
  'tableId',
  'rackNo',
] as const;

function readSide(body: JsonObject, field: 'winners' | 'losers'): string[] {
  const v = body[field];
  if (!Array.isArray(v) || v.length === 0 || v.length > MAX_SIDE_PLAYERS) {
    throw invalidInput(field, `${field} lists 1 to ${MAX_SIDE_PLAYERS} player ids.`);
  }
  return v.map((id, i) => {
    if (!isId(id)) throw invalidInput(`${field}[${i}]`, 'Not a player id.');
    return id;
  });
}

const DETAIL_KEYS = ['scores', 'raceTally', 'turns', 'tags', 'teamCredit', 'timedSession', 'timedMinutes', 'fixedAfter', 'raceInterrupted', 'breakerId', 'tournamentId'] as const;

/** A map of the game's player ids to numbers (scores, the race tally) - each from `min` to `max`. */
function playerNumbers(v: unknown, field: string, players: Set<string>, min = -1_000_000, max = 1_000_000): Record<string, number> {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) throw invalidInput(field, `${field} maps the game's player ids to numbers.`);
  const out: Record<string, number> = {};
  for (const [k, n] of Object.entries(v as JsonObject)) {
    if (!players.has(k)) throw invalidInput(field, `${field} names a player who isn't in this game.`);
    if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1_000_000) throw invalidInput(field, `${field} holds numbers.`);
    if (n < min || n > max) throw invalidInput(field, `${field} holds numbers from ${min} to ${max} (the game's target).`);
    out[k] = n;
  }
  return out;
}

function readDetails(v: unknown, players: Set<string>, scoreMax: number): Record<string, unknown> | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'object' || Array.isArray(v)) throw invalidInput('details', 'details is an object.');
  const d = v as JsonObject;
  allowOnlyAt(d, DETAIL_KEYS, 'details');
  const out: Record<string, unknown> = {};
  if (d.scores !== undefined && d.scores !== null) out.scores = playerNumbers(d.scores, 'details.scores', players, 0, scoreMax);
  if (d.raceTally !== undefined && d.raceTally !== null) out.raceTally = playerNumbers(d.raceTally, 'details.raceTally', players);
  if (d.turns !== undefined && d.turns !== null) {
    const t = d.turns;
    if (typeof t !== 'object' || Array.isArray(t)) throw invalidInput('details.turns', 'turns is { innings, best, safeties, fouls }.');
    const turns: Record<string, number> = {};
    for (const [k, n] of Object.entries(t as JsonObject)) {
      if (!['innings', 'best', 'safeties', 'fouls'].includes(k)) throw invalidInput(`details.turns.${k.slice(0, 20)}`, `Unexpected field "${k.slice(0, 20)}".`);
      if (n === null) continue;
      if (!Number.isSafeInteger(n) || (n as number) < 0 || (n as number) > 100_000) throw invalidInput(`details.turns.${k}`, 'A whole number.');
      turns[k] = n as number;
    }
    out.turns = turns;
  }
  if (d.tags !== undefined && d.tags !== null) {
    if (!Array.isArray(d.tags) || d.tags.length > 10) throw invalidInput('details.tags', 'At most 10 tags.');
    out.tags = d.tags.map((t, i) => {
      const s = cleanName(t, 40);
      if (s === null) throw invalidInput(`details.tags[${i}]`, 'A tag is 1-40 characters of plain text.');
      return s;
    });
  }
  if (d.teamCredit !== undefined && d.teamCredit !== null) {
    const s = cleanName(d.teamCredit, 80);
    if (s === null) throw invalidInput('details.teamCredit', 'teamCredit is 1-80 characters of plain text.');
    out.teamCredit = s;
  }
  for (const k of ['timedSession', 'fixedAfter', 'raceInterrupted'] as const) {
    if (d[k] === undefined || d[k] === null) continue;
    if (typeof d[k] !== 'boolean') throw invalidInput(`details.${k}`, `${k} is true or false.`);
    out[k] = d[k];
  }
  if (d.timedMinutes !== undefined && d.timedMinutes !== null) {
    if (!Number.isSafeInteger(d.timedMinutes) || (d.timedMinutes as number) < 1 || (d.timedMinutes as number) > 24 * 60) {
      throw invalidInput('details.timedMinutes', 'timedMinutes is 1 to 1440.');
    }
    out.timedMinutes = d.timedMinutes;
  }
  if (d.breakerId !== undefined && d.breakerId !== null) {
    if (!isId(d.breakerId) || !players.has(d.breakerId)) throw invalidInput('details.breakerId', "breakerId is one of the game's players.");
    out.breakerId = d.breakerId;
  }
  if (d.tournamentId !== undefined && d.tournamentId !== null) {
    if (typeof d.tournamentId !== 'string' || !/^[A-Za-z0-9._:-]{1,64}$/.test(d.tournamentId)) throw invalidInput('details.tournamentId', 'A short code.');
    out.tournamentId = d.tournamentId;
  }
  if (Object.keys(out).length === 0) return null;
  if (JSON.stringify(out).length > MAX_DETAILS_BYTES) throw invalidInput('details', `details is at most ${MAX_DETAILS_BYTES} bytes.`);
  return out;
}

function allowOnlyAt(body: JsonObject, allowed: readonly string[], at: string): void {
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) throw invalidInput(`${at}.${key.slice(0, 40)}`, `Unexpected field "${key.slice(0, 40)}".`);
  }
}

/** A finished game's body (POST /spaces/:id/games): every field checked; players by id, each once. */
export function readGame(body: JsonObject, now: number): GameInput {
  allowOnly(body, GAME_FIELDS);
  const playedAt = tsToMs(body.ts, now);
  if (playedAt === null) throw invalidInput('ts', 'ts is the game time as ISO 8601 in UTC (toISOString), after 2000 and at most 10 minutes ahead of the server\'s clock.');
  const gameType = optionalCode(body, 'gameType', 40);
  if (gameType === null) throw invalidInput('gameType', 'gameType is the game type id (e.g. "8ball").');
  const unitRaw = body.unit;
  let unit: string | null = null;
  if (unitRaw !== undefined && unitRaw !== null) {
    if (typeof unitRaw !== 'string' || !(UNITS as readonly string[]).includes(unitRaw)) throw invalidInput('unit', `unit is one of: ${UNITS.join(', ')}.`);
    unit = unitRaw;
  }
  const winners = readSide(body, 'winners');
  const losers = readSide(body, 'losers');
  const everyone = new Set([...winners, ...losers]);
  if (everyone.size !== winners.length + losers.length) throw invalidInput('losers', 'A player can be in a game only once.');
  const isTeam = optionalBool(body, 'isTeam') ?? false;
  const mvpId = optionalId(body, 'mvpId');
  if (mvpId !== null && !everyone.has(mvpId)) throw invalidInput('mvpId', "mvpId is one of the game's players.");
  let league: GameInput['league'] = null;
  if (body.league !== undefined && body.league !== null) {
    const l = body.league;
    if (typeof l !== 'object' || Array.isArray(l)) throw invalidInput('league', 'league is { format, scoreA, scoreB }.');
    allowOnlyAt(l as JsonObject, ['format', 'scoreA', 'scoreB'], 'league');
    const lo = l as JsonObject;
    const format = typeof lo.format === 'string' && (LEAGUE_FORMATS as readonly string[]).includes(lo.format) ? lo.format : null;
    if (format === null) throw invalidInput('league.format', `league.format is one of: ${LEAGUE_FORMATS.join(', ')}.`);
    const scoreA = optionalInt(lo, 'scoreA', 0, 10_000);
    const scoreB = optionalInt(lo, 'scoreB', 0, 10_000);
    if (scoreA === null || scoreB === null) throw invalidInput('league', 'league needs scoreA and scoreB.');
    if (winners.length !== 1 || losers.length !== 1) throw invalidInput('league', 'A league match is one player against one.');
    if (scoreA + scoreB > MAX_LEAGUE_RACKS) throw invalidInput('league', `A league match is at most ${MAX_LEAGUE_RACKS} racks in all (scoreA + scoreB).`);
    league = { format, scoreA, scoreB };
  }
  const target = optionalInt(body, 'target', 1, 100_000);
  if (target !== null && target > maxTarget(unit, gameType)) throw invalidInput('target', `target is at most ${MAX_TARGET_RACKS} racks, or ${MAX_TARGET_POINTS} points or balls.`);
  return {
    clientId: optionalCode(body, 'clientId', 64),
    sessionId: optionalId(body, 'sessionId'),
    day: optionalDay(body, 'day'),
    playedAt,
    gameType,
    gameLabel: optionalText(body, 'gameLabel', 80),
    unit,
    target,
    winners,
    losers,
    isTeam,
    rotatingTeams: (optionalBool(body, 'rotatingTeams') ?? false) && isTeam,
    raceId: optionalCode(body, 'raceId', 64),
    raceTarget: optionalInt(body, 'raceTarget', 1, 10_000),
    wonRace: optionalBool(body, 'wonRace') ?? false,
    raceCount: optionalInt(body, 'raceCount', 0, 100_000),
    mvpId,
    durationMs: optionalInt(body, 'durationMs', 0, 7 * 24 * 60 * 60 * 1000),
    ballsLeftOnTable: optionalInt(body, 'ballsLeftOnTable', 0, rackBalls(gameType)),
    pointsGapAtWin: optionalNumber(body, 'pointsGapAtWin', 0, 100_000),
    skunk: optionalBool(body, 'skunk') ?? false,
    league,
    details: readDetails(body.details, everyone, maxScore(gameType, unit, target)),
    timeZone: readTimeZone(body),
    tableId: optionalId(body, 'tableId'),
    rackNo: optionalInt(body, 'rackNo', 1, 10_000),
  };
}

/** The device's time zone: an IANA name's shape, or 400; one this runtime doesn't know is left out (never a real game refused for it). */
function readTimeZone(body: JsonObject): string | null {
  const v = body.timeZone;
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string' || v.length === 0 || v.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(v)) throw invalidInput('timeZone', 'timeZone is an IANA time zone, e.g. "America/Toronto".');
  return cleanTimeZone(v);
}
