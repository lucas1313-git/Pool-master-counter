// Clubs part 2: the routes (contract: docs/clubs-api.md; design: docs/clubs-design.md). Mounted by spaces.ts
// (registerSpaceRoutes) under /api/account, with its session, Club access, audit and limit helpers:
//   /spaces/:spaceId/players...      a Club's roster (adding: candidates, automatic same-person matches)
//   /spaces/:spaceId/sessions...     its sessions
//   /spaces/:spaceId/games...        its finished games (recorded by a manager's device; voided)
//   /spaces/:spaceId/leaderboard     its Leaderboard (its own games, the one rating)
//   /players/...                     one person across Clubs: their history, head-to-head, merging and un-merging, my player
//   /imports/...                     a local backup staged, then merged into a Club or kept as a new one
//   /admin/super-managers...         naming and removing super managers; /admin/ratings/...
//
// The rules of spaces.ts hold here too: nothing about who may do what comes from a body (unexpected fields are
// refused); a Club someone can't see answers 404 (and so do its players, games, sessions and other people's imports);
// a member whose role doesn't allow it gets 403; writes that depend on a role check it again in their own SQL
// (src/club-store.ts). And a player's contact details go only to super managers and the managers of the player's
// Clubs: never to players, never into an email or an audit row.
import type { Hono } from 'hono';
import type { AppEnv, Ctx } from './app.ts';
import { isId, isSpaceId, newId } from './crypto.ts';
import type { SqlDatabase } from './db.ts';
import { ApiError, forbidden, invalidInput, notFound } from './errors.ts';
import { hitRateLimit, RATE_LIMITS, type RateLimitBucket } from './rate-limit.ts';
import { clubOnlyRatings, countedGamesForReplay, settleRatings, storedRatings } from './club-ratings.ts';
import {
  addToRoster,
  candidates,
  canSeePlayer,
  clubGamesWithPlayers,
  clubsOfPlayer,
  countRoster,
  createRosterPlayer,
  createSession,
  currentPlayer,
  dedupKey,
  findGame,
  findGameByClientId,
  findGameByDedup,
  finishGame,
  findMerge,
  findSession,
  formatSerial,
  fullContactMatch,
  gameSize,
  headToHeadTotals,
  historyScope,
  insertGames,
  leaderboardRows,
  linkSuggestion,
  listGames,
  listSessions,
  managesAllClubsOf,
  MAX_ROSTER_PER_CLUB,
  MERGE_UNDO_MS,
  myPlayer,
  mergePlayers,
  NameTakenError,
  onRoster,
  ONBOARDED_GAMES,
  ownsAllClubsOf,
  playerLinked,
  playerHistory,
  playersOfGames,
  ratingOf,
  ratingsOf,
  roster,
  rosterEntry,
  rosterNamesIn,
  setContacts,
  undoMerge,
  unlinkPlayer,
  updateRoster,
  updateSession,
  countHeldGames,
  declineVoidRequest,
  findVoidRequest,
  gamesByIds,
  gamesMatching,
  gamesRecordedSince,
  type GamePick,
  heldGameIds,
  heldGames,
  clubImports,
  type HeldImportRow,
  openVoidRequest,
  openVoidRequests,
  requestVoids,
  restoreGame,
  shortName,
  userNames,
  voidGames,
  type HeldKind,
  type HeldPick,
  type VoidRequestRow,
  type VoidRole,
  ADMIN_SESSION_KINDS,
  SESSION_KINDS,
  type GameRow,
  type HistoryRow,
  type PlayerRow,
  type PreparedGame,
  type RosterRow,
  type SessionKind,
  type SessionRow,
  adminListPlayers,
  type AdminPlayerClubRow,
} from './club-store.ts';
import {
  applyPlayerMapping,
  checkAutoMatches,
  createImport,
  discardImport,
  finishImport,
  importCounts,
  ownMergesSince,
  importPlayers,
  managedRosters,
  MAX_IMPORT_BATCH_CONTAINERS,
  MAX_IMPORT_BATCH_DEPTH,
  MAX_IMPORT_PLAYERS,
  myImport,
  myImports,
  parseImportBatch,
  preparedFromStaged,
  setImportTarget,
  stageBatch,
  stagedGames,
  type ImportPlayerRow,
  type ImportRow,
  type VisibleRosterRow,
} from './club-import.ts';
import {
  cleanName,
  cleanTimeZone,
  GAME_TYPE_UNITS,
  msToTs,
  nameKey,
  optionalBool,
  optionalDay,
  optionalEmail,
  optionalId,
  optionalInt,
  optionalPhone,
  optionalText,
  own,
  poolDay,
  rackBalls,
  readGame,
  type GameInput,
} from './club-validate.ts';
import { playerEmailConfirmEmail, playerEmailNoticeEmail } from './email.ts';
import { registerIdentityRoutes } from './identity-routes.ts';
import { claimsElsewhere, findTable, playerAtOtherTable, registerTableRoutes } from './club-tables.ts';
import {
  applyContactNow,
  askablePlayer,
  clubsNotManagedBy,
  hasGames,
  linkNewPlayerToMember,
  linkRequestsIn,
  maskEmail,
  otherClubsOf,
  requestEmailChange,
  unseenMatches,
  waitingEmailsOf,
} from './player-identity.ts';
import { aliasesOf, liveClubsOf, mergedIntoRoster, mergedName, removedOf, type MergedFromRow } from './player-merges.ts';
import { registerNightRoutes } from './night-routes.ts';
import { registerGamblingRoutes } from './gambling-routes.ts';
import {
  changeWinner,
  gameNightClosed,
  nightChangesStatement,
  noteNightChanges,
  noteReopened,
  parseCorrection,
  poolDayStartMs,
  queueNightResults,
  readCorrection,
  reportEmailsOf,
  sendNightResults,
  sessionJson,
  setReportEmailByManager,
  type ChangeWinnerOutcome,
} from './nights.ts';
import { changeStatement, gameChangeStatement, importChangesStatement, recordChange } from './record-changes.ts';
import { DEFAULT_RATING, gameWeight, leagueMatchWeight, replayRatings } from './rating.ts';
import { hasGamesHere, nameReserved, renameStatement, wasNames } from './activity.ts';
import { lookalikeError, looksAlike, mixedScriptsError, mixedScriptWord, nearRosterPlayers, rosterLookalike } from './name-lookalikes.ts';
import { managesAnyClub, createSpace, countMemberships, listMySpaces, MAX_MEMBERSHIPS_PER_USER, recordSpaceEvents, storageUsed, type SpaceEvent, type SpaceRole } from './space-store.ts';
import type { Access, Perm, RouteHelpers, Who } from './spaces.ts';
import { listSuperManagers, nameSuperManager, removeSuperManager, superManagerActive } from './super-managers.ts';
import type { Config } from './config.ts';
import { allowOnly, jsonShapeProblem, parseJsonObject, readEmail, readPlayerName, readPlayerNameAsTyped, readSpaceName, type JsonObject } from './validate.ts';

/** What spaces.ts lends these routes. */
export interface ClubTools {
  h: RouteHelpers;
  signedIn(c: Ctx): Promise<Who>;
  access(c: Ctx, who: Who, opts?: { allowDeleted?: boolean; spaceId?: string }): Promise<Access>;
  audit(c: Ctx, event: Omit<SpaceEvent, 'ip'>): Promise<void>;
  input(c: Ctx, allowed: readonly string[]): Promise<JsonObject>;
  can(a: Access, perm: Perm): boolean;
  need(a: Access, perm: Perm): void;
  viaSiteManager(a: Access, perm: Perm): boolean;
  /** A super manager, or 403 (the /admin rule). */
  superManager(c: Ctx): Promise<Who>;
  /** ⏳ A new Club's ratings: waiting for a super manager's approval, or counted (NEW_CLUB_RATINGS). */
  newClubRatingsMode(config: Config, who: Who): 'counted' | 'pending';
  /** May this account create a Club (CLUB_CREATION) - and the 403 when not. */
  mayCreateClub(c: Ctx, who: Who): Promise<boolean>;
  cannotCreateClub(): ApiError;
  readLimits(c: Ctx, who: Who): Promise<void>;
  manageLimits(c: Ctx, who: Who): Promise<void>;
  netCheck(c: Ctx, bucket: RateLimitBucket): Array<[RateLimitBucket, string]>;
  raced(): ApiError;
  limitReached(message: string): ApiError;
  encodeCursor(values: Array<string | number>): string;
  decodeCursor(c: Ctx, shape: string): Array<string | number> | null;
  queryInt(c: Ctx, name: string, fallback: number, min: number, max: number): number;
}

const MAX_PAGE = 100;
const MAX_GAMES_PAGE = 200;
/** A game's ratings worked out right away (the walk is short when the game is the latest). */
const SETTLE_ON_RECORD = 5_000;
/**
 * How old a game recorded one by one may be (a device's offline queue): older games come with an import (limited to
 * 20 merges a day). A game far in the past makes every later game of its players - and theirs - worked out again, in
 * every Club: one by one, at the game-recording rate, that would be a cheap way to keep the replay busy.
 */
export const MAX_LIVE_GAME_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/**
 * A game sent more than this after it was played goes in ⏳ held ('late'): it waits for the Club's owner (2026-12-09,
 * the signed-in night test: Raf sent a week of games at 3:33 AM). The owner's and a super manager's own count at once -
 * they are who would count them.
 */
export const LATE_GAME_MS = 12 * 60 * 60 * 1000;
/** A member's games in one Club in an hour (by when they were sent); past that they go in ⏳ held ('burst' - A10). */
export const BURST_GAMES_PER_HOUR = 60;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** A take-back's reason: 1-200 characters, cleaned like other text (or one of the board's codes, "board:undo"...). */
const MAX_REASON = 200;
/** Games one bulk take-back (POST .../games/void-many) may touch. */
const MAX_VOID_MANY = 5_000;
/** The ⏳ late and burst games listed for the owner at once (Count them / Take them back go by these ids). */
const MAX_HELD_LISTED = 200;
/** "Changes to my record": the last 60 days. */
const RECORD_CHANGES_MS = 60 * DAY_MS;
/** The Leaderboard's per-player games for the app's other ranking methods (js/lib/leaderboard-methods.js). */
const MAX_METHOD_GAMES = 2_000;
const ALL_TIME_TO = 8_640_000_000_000_000; // (the largest Date)

function param(c: Ctx, name: string): string | undefined {
  return c.req.param(name) as string | undefined;
}

/** A merge or an un-merge by someone who doesn't own every Club involved (2026-12-09: a manager sees "Ask the owner"). */
function ownerOnly(): ApiError {
  return new ApiError(403, 'owner_only', 'Only the owner of every Club these players are on, or a super manager, can merge them or undo a merge: ask the owner.');
}

// ---- answers ---------------------------------------------------------------------------------

function ratingJson(rating: number | null, games: number | null) {
  const r = rating ?? DEFAULT_RATING;
  const g = games ?? 0;
  return { rating: r, ratingGames: g, provisional: g < ONBOARDED_GAMES };
}

/** "merged from Sam by Raf" on the kept player (2026-12-09): a merge into them these 30 days, not undone. */
interface MergedFrom {
  mergeId: string;
  name: string;
  by: string | null;
  at: number;
  canUndo: boolean;
}

/** What the Club's owner, managers and super managers see more of a roster entry (src/player-identity.ts, src/player-merges.ts). */
interface RosterExtras {
  superManager: boolean;
  emailPending?: { to: string | null; expiresAt: number } | null;
  linkRequests?: Array<{ userId: string; name: string | null; email: string; requestedAt: number }>;
  /** on the roster list: the merges into the player */
  mergedFrom?: MergedFrom[];
}

/**
 * A roster entry. `contact` only for the Club's owner, managers and super managers (`extras`) - and, on the roster
 * list, the merges into the player (`mergedFrom`). A place ⏳ waiting for approval, or one the player took herself off,
 * shows neither her contact details nor her rating (a super manager excepted): the Club isn't one of hers (2026-12-09,
 * the signed-in night test - an automatic match showed a player of another Club with her rating).
 */
function rosterJson(r: RosterRow, extras: RosterExtras | null) {
  const held = r.pending_since === null && r.left_at === null;
  const open = held || extras?.superManager === true;
  return {
    playerId: r.player_id,
    name: r.name,
    active: r.active === 1,
    addedAt: r.added_at,
    ...(open ? ratingJson(r.rating, r.rating_games) : { rating: null, ratingGames: null, provisional: null }),
    // (an account linked to this player who is a member of this Club - nothing about accounts elsewhere)
    member: r.account_member === 1,
    // (⏳ waiting for the player's - or her other Club's owner's - Accept; she took herself off this roster)
    pending: r.pending_since !== null,
    ...(r.left_at !== null && r.pending_since === null ? { left: true } : {}),
    ...(extras && open ? { contact: { email: r.email_norm, phone: r.phone_norm } } : {}),
    // (/manage's one Players list - the member's role here, B5.3; a new email waiting for its link; 🔗 accounts asking)
    ...(extras && r.member_role ? { memberRole: r.member_role, memberUserId: r.member_user_id } : {}),
    ...(extras && extras.emailPending ? { emailPending: extras.emailPending } : {}),
    ...(extras && extras.linkRequests?.length ? { linkRequests: extras.linkRequests } : {}),
    ...(extras && extras.mergedFrom ? { mergedFrom: extras.mergedFrom } : {}),
    // (🔔 the Club's night results by email - 2026-12-09, D2.1: on unless turned off, for a player linked to an account;
    // null for one who isn't - the scoreboard's own contact flag is theirs; and who set it last)
    ...(extras ? { reportEmail: r.user_id ? r.report_email !== 0 : null, reportEmailBy: r.user_id ? r.report_email_by : null } : {}),
  };
}

// (sessionJson: src/nights.ts - the night's routes answer sessions too)

function parseDetails(text: string | null): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Games as answered. Who recorded a game and who took it back (2026-12-09, the signed-in night test: "recorded by Raf
 * · sent 3:33 AM") go to those who see the Club's members - its owner, managers, super managers -, and to the person
 * themselves; a player sees neither (an account's name, or the start of its email, is not theirs to read).
 */
async function gamesJson(db: SqlDatabase, rows: GameRow[], view: { seesPeople: boolean; me: string }) {
  const players = await playersOfGames(db, rows.map((g) => g.id));
  const names = await userNames(db, rows.flatMap((g) => [g.recorded_by, g.voided_by]));
  const person = (id: string | null) => (id && (view.seesPeople || id === view.me) ? { userId: id, name: names.get(id) ?? '' } : null);
  return rows.map((g) => {
    const list = players.get(g.id) ?? [];
    const side = (won: number) =>
      list
        .filter((p) => p.won === won)
        .map((p) => ({ playerId: p.player_id, name: p.name, score: p.score, ratingBefore: p.rating_before, ratingAfter: p.rating_after, delta: p.delta }));
    const details = parseDetails(g.details);
    const league = details && details.league ? details.league : null;
    if (details) delete details.league;
    return {
      id: g.id,
      clientId: g.client_id,
      spaceId: g.space_id,
      sessionId: g.session_id,
      ts: msToTs(g.played_at),
      playedAt: g.played_at,
      gameType: g.game_type,
      gameLabel: g.game_label,
      unit: g.unit,
      target: g.target,
      isTeam: g.is_team === 1,
      rotatingTeams: g.rotating === 1,
      raceId: g.race_id,
      raceTarget: g.race_target,
      wonRace: g.won_race === 1,
      raceCount: g.race_count,
      mvpId: g.mvp_player_id,
      durationMs: g.duration_ms,
      ballsLeftOnTable: g.balls_left,
      pointsGapAtWin: g.points_gap,
      skunk: g.skunk === 1,
      league,
      weight: g.weight,
      source: g.source,
      counted: g.counted === 1,
      voided: g.voided_at !== null,
      recordedAt: g.recorded_at,
      recordedBy: person(g.recorded_by),
      // (⏳ waiting for the Club's owner: 'late' | 'burst' | 'import' - null once it counts, or when it never waited)
      held: g.held,
      importId: g.import_id,
      voidedAt: g.voided_at,
      voidedBy: g.voided_at === null ? null : person(g.voided_by),
      voidReason: g.voided_at === null ? null : g.void_reason,
      voidRole: g.voided_at === null ? null : g.void_role,
      // (✏️ the game a "Change winner…" replaced with this one - 2026-12-09)
      correctedFrom: g.corrected_from,
      // (🎱 the virtual table it was played at, and its rack number in its race - 2026-12-09; null for older games and imports)
      tableId: g.table_id,
      rackNo: g.rack_no,
      details: details && Object.keys(details).length ? details : null,
      winners: side(1),
      losers: side(0),
    };
  });
}

function historyJson(r: HistoryRow, others: Array<{ player_id: string; won: number; name: string }>, me: string) {
  const mine = others.filter((p) => p.player_id !== me);
  return {
    gameId: r.id,
    ts: msToTs(r.played_at),
    playedAt: r.played_at,
    club: { id: r.space_id, name: r.club_name, serial: formatSerial(r.serial) },
    session: r.session_id ? { id: r.session_id, kind: r.session_kind, label: r.session_label, day: r.session_day } : null,
    gameType: r.game_type,
    gameLabel: r.game_label,
    unit: r.unit,
    target: r.target,
    isTeam: r.is_team === 1,
    rotatingTeams: r.rotating === 1,
    result: r.won === 1 ? 'won' : 'lost',
    // (the app's own way: a winner's opponents are everyone they beat; a loser's, the winning side)
    teammates: mine.filter((p) => p.won === r.won && r.is_team === 1).map((p) => ({ playerId: p.player_id, name: p.name })),
    opponents: mine.filter((p) => p.won !== r.won).map((p) => ({ playerId: p.player_id, name: p.name })),
    rating: r.rating_after === null ? null : { before: r.rating_before, after: r.rating_after, delta: r.delta },
    wonRace: r.won_race === 1,
    raceId: r.race_id,
    raceTarget: r.race_target,
    skunk: r.skunk === 1,
    ballsLeftOnTable: r.balls_left,
    durationMs: r.duration_ms,
  };
}

function importJson(i: ImportRow, counts?: { players: number; games: number; first: number | null; last: number | null }) {
  let result: unknown = null;
  if (i.result) {
    try {
      result = JSON.parse(i.result);
    } catch {
      result = null;
    }
  }
  return {
    id: i.id,
    label: i.label,
    timeZone: i.time_zone,
    status: i.status,
    batches: i.batches,
    stagedBytes: i.staged_bytes,
    skipped: i.skipped,
    createdAt: i.created_at,
    expiresAt: i.expires_at,
    mergedAt: i.merged_at,
    spaceId: i.status === 'merged' ? i.target_space_id : null,
    result,
    ...(counts ? { players: counts.players, games: counts.games, firstGameAt: counts.first, lastGameAt: counts.last } : {}),
  };
}

// ---- the routes ------------------------------------------------------------------------------

// (the Hono app's exact type - its base path - doesn't matter here)
export function registerClubRoutes(app: Hono<AppEnv, any, any>, t: ClubTools): void {
  const { h } = t;
  const db = (c: Ctx) => h.deps(c).db;
  const now = (c: Ctx) => h.deps(c).now();
  // (🔐 a player's identity - its static paths, /players/requests and the like, before /players/:playerId)
  registerIdentityRoutes(app, t);
  // (🌙 the end of the evening - a night's numbers and emails, my last night, "Changes to my record": 2026-12-09)
  registerNightRoutes(app, t);
  registerGamblingRoutes(app, t); // (💰 the Club's money games: src/gambling-routes.ts)
  // (🎱 virtual tables - /spaces/:spaceId/tables..., 2026-12-09)
  registerTableRoutes(app, t);

  /** The role a change is said to be made in, on a player's record: the owner, a super manager, else the member's role. */
  function roleWord(a: Access): string | null {
    return a.role === 'owner' ? 'owner' : a.actor.siteManager ? 'super' : a.role;
  }

  async function cursorOf(c: Ctx, shape: 'nn' | 'ns'): Promise<Array<string | number> | null> {
    return t.decodeCursor(c, shape);
  }

  /** A time range from the query (?from=&to=, Unix ms; all of time by default). */
  function range(c: Ctx): { from: number; to: number } {
    const from = t.queryInt(c, 'from', 0, 0, ALL_TIME_TO);
    const to = t.queryInt(c, 'to', ALL_TIME_TO, 1, ALL_TIME_TO);
    if (to <= from) throw invalidInput('to', 'to must be after from.');
    return { from, to };
  }

  /** The Club's roster entry for a player in the path - or 404 (a player of another Club looks like no player). */
  async function rosterTarget(c: Ctx, a: Access): Promise<RosterRow> {
    const id = param(c, 'playerId');
    const row = isId(id) ? await rosterEntry(db(c), a.space.id, id) : null;
    if (!row) throw notFound('player');
    return row;
  }

  /** A player in the path as this user may see them at all: their history scope, or 404 for anything else. */
  async function visiblePlayer(c: Ctx, who: Who, id: string | undefined): Promise<{ player: PlayerRow; scope: 'all' | string[] }> {
    const player = isId(id) ? await currentPlayer(db(c), id) : null;
    const scope = player ? await historyScope(db(c), who.actor, player) : null;
    if (!player || scope === null) throw notFound('player');
    return { player, scope };
  }

  /** Whether this user sees a player's contact details: a super manager, or a manager of one of the player's Clubs. */
  async function seesContact(c: Ctx, who: Who, playerId: string): Promise<boolean> {
    return who.actor.siteManager || (await canSeePlayer(db(c), who.actor, playerId));
  }

  async function playerSummary(c: Ctx, who: Who, player: PlayerRow, scope: 'all' | string[]) {
    const clubs = await clubsOfPlayer(db(c), player.id, scope === 'all' ? null : scope);
    const r = await ratingOf(db(c), player.id);
    // (my own player: which of its Clubs I'm a member of, and the ones I left - the player page's "(left)" beside a Club,
    // "(not on the roster)" from `active`: 2026-12-09, the signed-in night test - "after leaving a Club or being taken
    // off its roster, the player page still says 'Plays in' it")
    const mine = player.user_id === who.user.id ? await myClubStanding(c, who.user.id) : null;
    return {
      playerId: player.id,
      // (the name they go by in the caller's own Club when the caller sees only their Clubs: display_name is the name
      // they were first added under - perhaps by another Club, whose naming isn't the caller's to read)
      name: scope === 'all' ? player.display_name : (clubs[0]?.name ?? null),
      ...ratingJson(r.rating, r.games),
      clubs: clubs.map((x) => ({
        id: x.space_id,
        name: x.space_name,
        serial: formatSerial(x.serial),
        playerName: x.name,
        active: x.active === 1,
        ...(mine ? { member: mine.member.has(x.space_id), left: !mine.member.has(x.space_id) && mine.left.has(x.space_id) } : {}),
      })),
      me: player.user_id === who.user.id,
      ...((await seesContact(c, who, player.id)) ? { contact: { email: player.email_norm, phone: player.phone_norm } } : {}),
    };
  }

  /** The Clubs I'm a member of, and the ones I left (my own `member_left` in their trail) - see playerSummary. */
  async function myClubStanding(c: Ctx, userId: string): Promise<{ member: Set<string>; left: Set<string> }> {
    const member = new Set((await listMySpaces(db(c), userId)).map((s) => s.id));
    const { results } = await db(c)
      .prepare("SELECT DISTINCT space_id FROM space_events WHERE actor_user_id = ?1 AND type = 'member_left' AND space_id IS NOT NULL LIMIT 500")
      .bind(userId)
      .all<{ space_id: string }>();
    return { member, left: new Set(results.map((x) => x.space_id)) };
  }

  // ---- a Club's roster -----------------------------------------------------------------------

  // GET /spaces/:spaceId/players?inactive=1 - the Club's players (only its own). Members; contact details for the
  // owner, managers and super managers only - with, for them, a new email waiting for its link and the accounts asking
  // to be linked (🔗 "Is this you?" - 2026-12-09).
  app.get('/spaces/:spaceId/players', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'read');
    const rows = await roster(db(c), a.space.id, c.req.query('inactive') === '1');
    if (!t.can(a, 'members')) {
      // (for every member, the names merged away here and the players taken off, so a scoreboard renames the one and
      // never makes either again - "one merge must hold everywhere")
      const was = await wasNames(db(c), a.space.id, rows.map((r) => r.player_id), now(c));
      return c.json({
        players: rows.map((r) => ({ ...rosterJson(r, null), ...(was.has(r.player_id) ? { wasName: was.get(r.player_id) } : {}) })),
        aliases: (await aliasesOf(db(c), a.space.id)).map((x) => ({ name: x.name, playerId: x.player_id, intoPlayerId: x.into_player_id, intoName: x.into_name, at: x.merged_at })),
        removed: (await removedOf(db(c), a.space.id)).map((x) => ({ name: x.name, playerId: x.player_id, at: x.updated_at })),
      });
    }
    // (2026-12-09: for its admins, each player's merges these 30 days - "merged from Sam by Raf", ↺ Un-merge for the
    // owner of all the kept player's Clubs or a super manager; a new email waiting for its link; 🔗 accounts asking)
    const merges = await mergedIntoRoster(db(c), a.space.id, now(c));
    const undoable = new Map<string, boolean>();
    for (const pid of merges.keys()) undoable.set(pid, who.actor.siteManager || (await ownsAllClubsOf(db(c), who.user.id, pid)));
    const mergedFrom = (pid: string): MergedFrom[] =>
      (merges.get(pid) ?? []).map((m: MergedFromRow) => ({ mergeId: m.id, name: m.name, by: m.by_name || m.by_email || null, at: m.merged_at, canUndo: undoable.get(pid) === true }));
    const waiting = await waitingEmailsOf(db(c), rows.map((r) => r.player_id), now(c));
    const asking = new Map<string, Array<{ userId: string; name: string | null; email: string; requestedAt: number }>>();
    for (const q of await linkRequestsIn(db(c), a.space.id)) {
      asking.set(q.player_id, [...(asking.get(q.player_id) ?? []), { userId: q.user_id, name: q.name, email: q.email, requestedAt: q.requested_at }]);
    }
    const superManager = a.actor.siteManager;
    const aliases = await aliasesOf(db(c), a.space.id);
    const removed = await removedOf(db(c), a.space.id);
    // ("(was Denis)" for a week after a rename - finding A13)
    const was = await wasNames(db(c), a.space.id, rows.map((r) => r.player_id), now(c));
    return c.json({
      players: rows.map((r) => ({
        ...rosterJson(r, { superManager, emailPending: waiting.get(r.player_id) ?? null, linkRequests: asking.get(r.player_id), mergedFrom: mergedFrom(r.player_id) }),
        ...(was.has(r.player_id) ? { wasName: was.get(r.player_id) } : {}),
      })),
      aliases: aliases.map((x) => ({ name: x.name, playerId: x.player_id, intoPlayerId: x.into_player_id, intoName: x.into_name, at: x.merged_at })),
      removed: removed.map((x) => ({ name: x.name, playerId: x.player_id, at: x.updated_at })),
    });
  });

  // POST /spaces/:spaceId/players/candidates { name?, email?, phone? } - who this might be (decision 1), among the
  // players the caller may see: those on the rosters of the Clubs they own or manage (super managers: everyone). A
  // player elsewhere with this email or phone: only that one exists - "ask to add them?" (A6.3, 2026-12-09: never
  // another Club's name, their rating or contact details; asking makes a place that waits for their Accept).
  app.post('/spaces/:spaceId/players/candidates', async (c) => {
    const who = await t.signedIn(c);
    await h.limit(c, ['clubCandidatesUser', who.user.id]);
    const a = await t.access(c, who);
    t.need(a, 'members');
    const body = await t.input(c, ['name', 'email', 'phone']);
    const name = body.name === undefined || body.name === null || body.name === '' ? null : await rosterName(c, a, body, 'name', 'members');
    const email = optionalEmail(body, 'email');
    const phone = optionalPhone(body, 'phone');
    if (!name && !email && !phone) throw invalidInput('name', 'Give a name, an email or a phone number.');
    const found = await candidates(db(c), { actor: a.actor, name, email, phone });
    // (🔤 2026-12-09, the signed-in night test: "BigEd" went on next to "Big Ed" without a question - the players NEAR the
    // name - case, spaces, hyphens, apostrophes, accents and look-alike letters aside - on the rosters of the caller's
    // own Clubs and this one, as name matches marked `near`, under the name they were found by)
    const near = name ? await nearRosterPlayers(db(c), { userId: who.user.id, spaceId: a.space.id, name, exclude: found.map((r) => r.id) }) : [];
    const rows = [...found, ...near];
    const here = await onRoster(db(c), a.space.id, rows.map((r) => r.id));
    const ratings = await ratingsOf(db(c), rows.map((r) => r.id));
    const out: Array<Record<string, unknown>> = [];
    for (const r of rows) {
      const clubs = await clubsOfPlayer(db(c), r.id);
      const mine = [];
      for (const x of clubs) {
        if (a.actor.siteManager || (await canManage(c, who, x.space_id))) mine.push({ id: x.space_id, name: x.space_name, serial: formatSerial(x.serial), playerName: x.name, active: x.active === 1 });
      }
      const rt = ratings.get(r.id);
      const nearName = 'near_name' in r ? r.near_name : null;
      out.push({
        playerId: r.id,
        // (a manager sees them under their name in one of the manager's own Clubs, never another Club's naming)
        name: nearName ?? (a.actor.siteManager ? r.display_name : (mine[0]?.playerName ?? null)),
        match: [...(r.by_email ? ['email'] : []), ...(r.by_phone ? ['phone'] : []), ...(r.by_name ? ['name'] : [])],
        ...(nearName !== null ? { near: true } : {}),
        // (the same person, automatically, if added with this email and phone)
        automatic: r.by_email === 1 && r.by_phone === 1,
        onThisRoster: here.has(r.id),
        clubs: mine,
        contact: { email: r.email_norm, phone: r.phone_norm },
        ...ratingJson(rt?.rating ?? null, rt?.games ?? null),
      });
    }
    // (someone the caller can't see has this email or phone: that's all that's said - no id, name, Club or rating)
    if (!a.actor.siteManager && (email || phone)) {
      const seen = rows.map((r) => r.id);
      const unseen = await unseenMatches(db(c), rows.some((r) => r.by_email === 1) ? null : email, rows.some((r) => r.by_phone === 1) ? null : phone, seen);
      // (automatic: adding with this email and phone would be that player - the match POST players makes, a linked
      // account's phone included; it never shows the phone itself)
      const auto = email && phone ? await fullContactMatch(db(c), email, phone) : null;
      const automatic = auto !== null && !seen.includes(auto);
      if (unseen.email || unseen.phone || automatic) {
        out.push({ playerId: null, exists: true, match: [...(unseen.email || automatic ? ['email'] : []), ...(unseen.phone || automatic ? ['phone'] : [])], automatic, askToAdd: true });
      }
    }
    return c.json({ candidates: out });
  });

  // 🔤 Look-alike names (2026-12-09, the signed-in night test: "Zое" - a Cyrillic о and е - sat next to "Zoe" at #3 on
  // the Leaderboard; src/name-lookalikes.ts). Each refusal goes into the Club's Activity (name_lookalike_refused, detail
  // "mixed" | "lookalike" - never the name typed; a look-alike's target, the player it looks like), and from there into
  // the 🚩 flag lookalike_names.
  async function refusedName(c: Ctx, a: Access, kind: 'mixed' | 'lookalike', perm: Perm, targetPlayerId: string | null): Promise<void> {
    await t.audit(c, { type: 'name_lookalike_refused', spaceId: a.space.id, actorUserId: a.user.id, viaSiteManager: t.viaSiteManager(a, perm), targetPlayerId, detail: kind });
  }
  /**
   * A player's name from the body (readPlayerName's rules). One with a word mixing alphabets is refused - recorded
   * first: as a look-alike when it looks like another active player's here ("Zое looks like Zoe"), else for mixing
   * alphabets. `self`: the player it's for (a rename), never "another" - and their name now, `current`, sent back as it
   * is (one from before this rule) passes.
   */
  async function rosterName(c: Ctx, a: Access, body: JsonObject, field: string, perm: Perm, self: string | null = null, current: string | null = null): Promise<string> {
    const name = readPlayerNameAsTyped(body, field);
    if (name === current || mixedScriptWord(name) === null) return name;
    await refuseLookalike(c, a, name, perm, self, field);
    await refusedName(c, a, 'mixed', perm, self);
    throw mixedScriptsError(field);
  }
  /** 409 name_lookalike - recorded first - when `name` looks like another active player's on the Club's roster. */
  async function refuseLookalike(c: Ctx, a: Access, name: string, perm: Perm, exceptPlayerId: string | null, field = 'name'): Promise<void> {
    const like = await rosterLookalike(db(c), a.space.id, name, exceptPlayerId);
    if (!like) return;
    await refusedName(c, a, 'lookalike', perm, like.playerId);
    throw lookalikeError(name, like.name, field);
  }

  async function canManage(c: Ctx, who: Who, spaceId: string): Promise<boolean> {
    const row = await db(c)
      .prepare("SELECT 1 AS ok FROM space_members WHERE space_id = ?1 AND user_id = ?2 AND role IN ('owner', 'manager')")
      .bind(spaceId, who.user.id)
      .first<{ ok: number }>();
    return row !== null;
  }

  /**
   * Whether putting this existing player on the Club's roster has to wait for an Accept (A6.1, 2026-12-09, the signed-in
   * night test: a manager pulled players from other Clubs into his own): they hold a place in a live Club the caller
   * doesn't manage - the player decides if she has an account, else that Club's owner. Not for a super manager. And a
   * ⏳ Club still waiting for a super manager's approval may not take a player of another Club at all (A6.2).
   */
  async function rosterApproval(c: Ctx, a: Access, playerId: string): Promise<{ pending: boolean; others: string[] }> {
    if (a.actor.siteManager) return { pending: false, others: [] };
    const d = h.deps(c);
    const others = await otherClubsOf(d.db, playerId, a.space.id);
    if (others.length && a.space.ratings_mode === 'pending') {
      throw new ApiError(403, 'club_pending_approval', "This Club waits for a super manager's approval: until then it can't add players who play in other Clubs.");
    }
    const unmanaged = others.length ? await clubsNotManagedBy(d.db, a.actor.userId, playerId, a.space.id) : [];
    return { pending: unmanaged.length > 0, others };
  }

  // POST /spaces/:spaceId/players { name, email?, phone?, playerId?, ask? } - puts a player on the Club's roster: an
  // existing one (playerId: one the caller may see - a candidate), the same person automatically when the email AND
  // the phone match a player anywhere (nothing contradicting), the player "a player with this email exists" meant
  // (ask: true - A6.3), or a new player. Owner, managers, super managers. A player of a Club the caller doesn't manage
  // goes on ⏳ waiting for their Accept (pending: true - A6.1); a new player made with the confirmed address of an
  // account already in this Club is linked to it at once (B5.1).
  app.post('/spaces/:spaceId/players', async (c) => {
    const who = await t.signedIn(c);
    // (every attempt counts - matched or not: an address-and-number pair can't be tried at will)
    await h.limit(c, ['clubPlayerAddIp', h.ipSubject(c)], ['clubPlayerAddUser', who.user.id]);
    const a = await t.access(c, who);
    const body = await t.input(c, ['name', 'email', 'phone', 'playerId', 'ask']);
    // (🎱 a game starter puts a new name on the roster to play it - no contact details, nobody from another Club:
    // those, an admin's - 2026-12-08)
    const nameOnly = body.email === undefined && body.phone === undefined && body.playerId === undefined && body.ask === undefined;
    const perm = nameOnly && !t.can(a, 'members') ? 'games' : 'members';
    t.need(a, perm);
    const name = await rosterName(c, a, body, 'name', perm);
    if (body.ask !== undefined && body.ask !== true) throw invalidInput('ask', 'ask is true or left out.');
    const d = h.deps(c);
    // (🔀 a name merged into another player here is never made again - a scoreboard that kept "BigEd" is told he's "Big
    // Ed" now; adding a known player by id is the manager's own choice - 2026-12-09, "one merge must hold everywhere")
    if (body.playerId === undefined) {
      const kept = await mergedName(d.db, a.space.id, name);
      if (kept) throw new ApiError(409, 'merged_name', 'That name was merged into another player in this Club: use that player.', { field: 'name', details: { player: kept } });
    }
    // (🔤 never next to a player whose name it looks like: "Zое looks like Zoe")
    await refuseLookalike(c, a, name, perm, isId(body.playerId) ? body.playerId : null);
    if ((await countRoster(d.db, a.space.id)) >= MAX_ROSTER_PER_CLUB) throw t.limitReached(`A Club's roster holds at most ${MAX_ROSTER_PER_CLUB} players.`);
    let playerId: string | null = null;
    let how: 'new' | 'existing' | 'auto' | 'asked';
    let approval: { pending: boolean; others: string[] } = { pending: false, others: [] };
    let linkedTo: string | null = null;
    try {
      if (body.playerId !== undefined) {
        if (body.email !== undefined || body.phone !== undefined || body.ask !== undefined) throw invalidInput('playerId', 'Add an existing player by their id alone (change their contact details with update).');
        const existing = isId(body.playerId) ? await currentPlayer(d.db, body.playerId) : null;
        if (!existing || !(await canSeePlayer(d.db, a.actor, existing.id))) throw notFound('player');
        playerId = existing.id;
        how = 'existing';
        approval = await rosterApproval(c, a, playerId);
        if (!(await addToRoster(d.db, { spaceId: a.space.id, playerId, name, actor: a.actor, now: d.now(), pending: approval.pending }))) throw t.raced();
      } else {
        const email = optionalEmail(body, 'email');
        const phone = optionalPhone(body, 'phone');
        const match = body.ask === true ? await askablePlayer(d.db, email, phone) : email && phone ? await fullContactMatch(d.db, email, phone) : null;
        if (body.ask === true && !email && !phone) throw invalidInput('email', 'Give the email or the phone number of the player to ask for.');
        if (body.ask === true && !match) throw notFound('player');
        if (match) {
          playerId = match;
          how = body.ask === true ? 'asked' : 'auto';
          approval = await rosterApproval(c, a, playerId);
          if (!(await addToRoster(d.db, { spaceId: a.space.id, playerId, name, actor: a.actor, now: d.now(), pending: approval.pending }))) throw t.raced();
        } else {
          how = 'new';
          playerId = await createRosterPlayer(d.db, { spaceId: a.space.id, name, email, phone, actor: a.actor, now: d.now(), roles: perm === 'games' ? ['owner', 'manager', 'starter'] : undefined });
          if (!playerId) throw t.raced();
          // (B5.1, the owner: "link to the member's account at once when the email matches a confirmed member of this
          // Club" - a new player only: no history to take over)
          if (email) linkedTo = await linkNewPlayerToMember(d.db, { playerId, spaceId: a.space.id, email, phone, now: d.now() });
        }
      }
    } catch (err) {
      if (err instanceof NameTakenError) throw new ApiError(409, 'conflict', 'Another player in this Club has that name.', { field: 'name' });
      if (err instanceof ApiError && err.code === 'conflict') {
        t.need(await t.access(c, who), perm); // (404 or 403 as it now stands)
      }
      throw err;
    }
    const entry = await rosterEntry(d.db, a.space.id, playerId);
    if (!entry) throw t.raced();
    const via = t.viaSiteManager(a, 'members');
    if (entry.pending_since !== null) {
      // ⏳ written into both Clubs' Activity: the asking one (how), each of the player's own (which Club asks)
      await t.audit(c, { type: 'roster_request_created', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: via, targetPlayerId: playerId, detail: how });
      for (const other of approval.others) {
        await t.audit(c, { type: 'roster_request_created', spaceId: other, actorUserId: who.user.id, targetPlayerId: playerId, detail: `from:${a.space.id}` });
      }
    } else {
      await t.audit(c, { type: 'club_player_added', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: via, targetPlayerId: playerId, detail: how === 'asked' ? 'existing' : how });
      // (an existing player put on a roster: a line of their "Changes to my record" - 2026-12-09, D4; a new one has none yet)
      if (how !== 'new') await recordChange(d.db, { playerIds: [playerId], spaceId: a.space.id, gameId: null, kind: 'roster_added', actorUserId: who.user.id, role: roleWord(a), now: d.now() });
    }
    if (linkedTo) await t.audit(c, { type: 'player_account_linked', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: via, targetUserId: linkedTo, targetPlayerId: playerId });
    const pending = entry.pending_since !== null;
    return c.json({ player: rosterJson(entry, { superManager: a.actor.siteManager }), matched: how, ...(pending ? { pending: true } : {}) }, how === 'new' ? 201 : 200);
  });

  // POST /spaces/:spaceId/players/:playerId/update { name?, active?, email?, phone? } - renames them in this Club,
  // takes them off (active: false) or puts them back on its roster - games stay either way. Contact details: only
  // someone who manages every Club the player is in, or a super manager (the player is one person everywhere) - and,
  // once the player has games or an account, only the OWNER of every one of those Clubs (A5.1, 2026-12-09, the signed-in
  // night test: a manager moved a player's email to his sock puppet's address). A new email counts once the link sent
  // to it is opened (the old address is told - A5.2); a phone, or an email removed, at once. Each change is its own
  // Activity line ("contact:<change id>": who, and the masked values - A5.4).
  app.post('/spaces/:spaceId/players/:playerId/update', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'members');
    const body = await t.input(c, ['name', 'active', 'email', 'phone', 'reportEmail']);
    const target = await rosterTarget(c, a);
    const name = body.name === undefined ? null : await rosterName(c, a, body, 'name', 'members', target.player_id, target.name);
    const active = optionalBool(body, 'active');
    const contactChange = body.email !== undefined || body.phone !== undefined;
    const email = body.email === undefined ? undefined : optionalEmail(body, 'email');
    const phone = body.phone === undefined ? undefined : optionalPhone(body, 'phone');
    const reportEmail = optionalBool(body, 'reportEmail');
    const d = h.deps(c);
    // 🔔 the Club's night results by email (2026-12-09, D2.1 - /manage › Edit…'s "🔔 report"): only for a player linked
    // to an account (the others keep the scoreboard's own contact flag), and never turned back on by a manager once the
    // player turned it off herself - checked before anything else changes.
    if (reportEmail !== null) {
      if (target.user_id === null) throw new ApiError(409, 'not_linked', "This player has no account: the Club can't email them. The scoreboard's contact sheet keeps their own choice.", { field: 'reportEmail' });
      if (reportEmail && target.report_email === 0 && target.report_email_by === 'player') {
        throw new ApiError(409, 'player_choice', 'This player turned the results emails off themselves: only they can turn them back on.', { field: 'reportEmail' });
      }
    }
    if (contactChange && !a.actor.siteManager) {
      const guarded = target.user_id !== null || (await hasGames(d.db, target.player_id));
      if (guarded && !(await ownsAllClubsOf(d.db, who.user.id, target.player_id))) {
        throw new ApiError(403, 'owner_only', 'This player has games or an account: only the owner of every Club they play in (or a super manager) can change their email or phone. Ask the owner.');
      }
      if (!guarded && !(await managesAllClubsOf(d.db, who.user.id, target.player_id))) {
        throw forbidden("This player also plays in Clubs you don't manage: a super manager can change their contact details.");
      }
    }
    const details: string[] = [];
    // ✏️ A rename (finding A13, 2026-12-09: a manager renamed Denis - a 2-14 record - onto "Sam", the name his merge had
    // just freed). A player with games here is renamed by the owner only (the new name lands on every one of them);
    // never onto a member's scoreboard name, or the name of a player taken off this roster or merged away from it in
    // the last 30 days. Kept old → new (Activity's "renamed Denis → Sam", the Leaderboard's "(was Denis)").
    const renamed = name !== null && name !== target.name;
    if (renamed && nameKey(name) !== nameKey(target.name)) {
      if (a.role !== 'owner' && !a.actor.siteManager && (await hasGamesHere(d.db, a.space.id, target.player_id))) {
        throw new ApiError(403, 'owner_only', "This player has games here: only the Club's owner can rename them. Ask the owner.");
      }
      const reserved = await nameReserved(d.db, { spaceId: a.space.id, playerId: target.player_id, name, now: d.now() });
      if (reserved) {
        const why = {
          member_link: "That name is a member's scoreboard name in this Club.",
          recently_removed: 'A player taken off this roster in the last 30 days had that name.',
          recently_merged: 'A player merged away from this Club in the last 30 days had that name.',
        }[reserved];
        throw new ApiError(409, 'name_reserved', why, { field: 'name', details: { reason: reserved } });
      }
    }
    // (🔤 renamed, or put back on the roster: never next to a player whose name it looks like - "Zое looks like Zoe")
    if (renamed || (active === true && target.active === 0)) await refuseLookalike(c, a, name ?? target.name, 'members', target.player_id);
    if (name !== null || active !== null) {
      try {
        if (!(await updateRoster(d.db, { spaceId: a.space.id, playerId: target.player_id, name, active, actor: a.actor, now: d.now() }))) throw t.raced();
      } catch (err) {
        if (err instanceof NameTakenError) throw new ApiError(409, 'conflict', 'Another player in this Club has that name.', { field: 'name' });
        throw err;
      }
      // (each a line of the player's "Changes to my record" too - renamed, taken off, put back: 2026-12-09, D4)
      const line = { playerIds: [target.player_id], spaceId: a.space.id, gameId: null, actorUserId: who.user.id, role: roleWord(a), now: d.now() };
      if (renamed) {
        const kept = renameStatement(d.db, { spaceId: a.space.id, playerId: target.player_id, oldName: target.name, newName: name, by: who.user.id, now: d.now() });
        await d.db.batch([kept.statement, changeStatement(d.db, { ...line, kind: 'renamed', refId: kept.id })]);
        details.push(`name;rename:${kept.id}`);
      } else if (name !== null) details.push('name');
      if (active !== null) details.push(active ? 'active' : 'inactive');
      if (active !== null && active !== (target.active === 1)) await recordChange(d.db, { ...line, kind: active ? 'roster_added' : 'roster_removed' });
    }
    if (reportEmail !== null) {
      const set = await setReportEmailByManager(d.db, { spaceId: a.space.id, playerId: target.player_id, on: reportEmail, actor: a.actor });
      if (set === 'player_choice') throw new ApiError(409, 'player_choice', 'This player turned the results emails off themselves: only they can turn them back on.', { field: 'reportEmail' });
      if (set === 'not_linked') throw new ApiError(409, 'not_linked', "This player has no account: the Club can't email them.", { field: 'reportEmail' });
      if (set === 'gone') throw t.raced();
      details.push(reportEmail ? 'report:on' : 'report:off');
    }
    let emailPending: { to: string | null; expiresAt: number } | null = null;
    if (contactChange) {
      const before = await currentPlayer(d.db, target.player_id);
      if (!before) throw t.raced();
      const base = { playerId: before.id, spaceId: a.space.id, actorId: who.user.id, now: d.now() };
      const serial = formatSerial(a.space.serial);
      if (phone !== undefined && phone !== before.phone_norm) {
        details.push(`contact:${await applyContactNow(d.db, { ...base, kind: 'phone', oldValue: before.phone_norm, newValue: phone })}`);
      }
      if (email === null && before.email_norm !== null) {
        details.push(`contact:${await applyContactNow(d.db, { ...base, kind: 'email', oldValue: before.email_norm, newValue: null })}`);
        const old = before.email_norm;
        h.afterAnswer(c, 'sending email', () => d.email.send(playerEmailNoticeEmail(old, d.config.appOrigin, serial, true)));
      } else if (email && email !== before.email_norm) {
        const asked = await requestEmailChange(d.db, { ...base, oldEmail: before.email_norm, newEmail: email });
        details.push(`contact:${asked.id}`);
        emailPending = { to: maskEmail(email), expiresAt: asked.expiresAt };
        const link = `${d.config.appOrigin}/verify-email?for=player&token=${asked.token}`;
        const old = before.email_norm;
        h.afterAnswer(c, 'sending email', async () => {
          await d.email.send(playerEmailConfirmEmail(email, link, serial));
          if (old) await d.email.send(playerEmailNoticeEmail(old, d.config.appOrigin, serial, false));
        });
      }
    }
    for (const detail of details) {
      await t.audit(c, { type: 'club_player_updated', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: t.viaSiteManager(a, 'members'), targetPlayerId: target.player_id, detail });
    }
    const entry = await rosterEntry(d.db, a.space.id, target.player_id);
    if (!entry) throw t.raced();
    emailPending = emailPending ?? (await waitingEmailsOf(d.db, [target.player_id], d.now())).get(target.player_id) ?? null;
    return c.json({ player: rosterJson(entry, { superManager: a.actor.siteManager, emailPending }), ...(emailPending ? { emailPending } : {}) });
  });

  // ---- one person across Clubs ---------------------------------------------------------------

  // GET /players/me - the player linked to my account, with my Clubs (each: `member` - am I in that Club; the Clubs I'm
  // not in offer "Remove me from this roster" - A6.4) and my rating. Nothing links by itself any more (A5.3, 2026-12-09,
  // the signed-in night test: a sock puppet whose address a manager typed in linked itself to a player's history):
  // with no player yet, `suggestion` - 🔗 "Is this you?" (their name in a Club, that Club) - which I ask a manager of
  // that Club to confirm (POST /players/:id/claim). { player: null, suggestion: null } when there's neither.
  app.get('/players/me', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const player = await myPlayer(db(c), who.user.id);
    if (!player) {
      const s = await linkSuggestion(db(c), who.user);
      return c.json({
        player: null,
        suggestion: s
          ? { playerId: s.player_id, name: s.name, club: { id: s.space_id, name: s.space_name, serial: formatSerial(s.serial) }, requested: s.request === 'pending' }
          : null,
      });
    }
    // (each Club's member / left come from playerSummary - my own player)
    const summary = await playerSummary(c, who, player, 'all');
    // (🔔 reportEmail: the Club's night results by email for my place there - on unless I turned it off: 2026-12-09, D2.1;
    // "Changes to my record" is src/night-routes.ts's since the end of the evening)
    const report = await reportEmailsOf(db(c), player.id);
    return c.json({
      player: { ...summary, clubs: summary.clubs.map((x) => ({ ...x, reportEmail: report.get(x.id) !== false })) },
      suggestion: null,
    });
  });

  // GET /players/:playerId - one player as the caller may see them (decision 4, narrowed: their own Clubs only,
  // unless they're the player or a super manager).
  app.get('/players/:playerId', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const { player, scope } = await visiblePlayer(c, who, param(c, 'playerId'));
    return c.json({ player: await playerSummary(c, who, player, scope), scope: scope === 'all' ? 'all' : 'clubs' });
  });

  // GET /players/:playerId/history?cursor=&limit= - their games, newest first, each with its Club and session, the
  // opponents and the rating move: across every Club for the player themselves and super managers; anyone else - a
  // Club's owner and managers too - sees the games of their own Clubs only (decision 4 as narrowed by the security
  // review of 2026-12-07).
  app.get('/players/:playerId/history', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const { player, scope } = await visiblePlayer(c, who, param(c, 'playerId'));
    const limit = t.queryInt(c, 'limit', 50, 1, MAX_PAGE);
    const after = (await cursorOf(c, 'nn')) as [number, number] | null;
    const rows = await playerHistory(db(c), { playerId: player.id, scope, after, limit });
    const others = await playersOfGames(db(c), rows.map((r) => r.id));
    const last = rows[rows.length - 1];
    return c.json({
      player: await playerSummary(c, who, player, scope),
      scope: scope === 'all' ? 'all' : 'clubs',
      games: rows.map((r) => historyJson(r, others.get(r.id) ?? [], player.id)),
      cursor: rows.length === limit && last ? t.encodeCursor([last.played_at, last.ord]) : null,
    });
  });

  // GET /players/:playerId/head-to-head/:otherId?cursor=&limit= - the two players' games together (against each
  // other, or on one team), within what the caller sees of the first player's history.
  app.get('/players/:playerId/head-to-head/:otherId', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const { player, scope } = await visiblePlayer(c, who, param(c, 'playerId'));
    const myName = scope === 'all' ? player.display_name : ((await clubsOfPlayer(db(c), player.id, scope))[0]?.name ?? null);
    const otherParam = param(c, 'otherId');
    // (taken as given: a merged player's old id has no games left, so nothing - and never where it went)
    const otherId = isId(otherParam) ? otherParam : null;
    if (!otherId) throw notFound('player');
    const limit = t.queryInt(c, 'limit', 50, 1, MAX_PAGE);
    const after = (await cursorOf(c, 'nn')) as [number, number] | null;
    const totals = await headToHeadTotals(db(c), player.id, otherId, scope);
    const rows = await playerHistory(db(c), { playerId: player.id, scope, after, limit, withPlayer: otherId });
    const others = await playersOfGames(db(c), rows.map((r) => r.id));
    const otherName = rows.length ? (others.get(rows[0]!.id) ?? []).find((p) => p.player_id === otherId)?.name ?? null : null;
    const last = rows[rows.length - 1];
    return c.json({
      player: { playerId: player.id, name: myName },
      other: { playerId: otherId, name: otherName },
      totals: { games: totals.against, wins: totals.a_wins, losses: totals.b_wins, together: totals.together, togetherWins: totals.together_wins },
      games: rows.map((r) => historyJson(r, others.get(r.id) ?? [], player.id)),
      cursor: rows.length === limit && last ? t.encodeCursor([last.played_at, last.ord]) : null,
    });
  });

  // POST /players/merge { fromPlayerId, intoPlayerId } - the two are one person: from's history follows into, and
  // ratings are worked out again. A super manager, or the owner of every Club either of them is on (a deleted one
  // waiting for its purge too); never a player linked to an account or to a member's scoreboard name, short of a super
  // manager (2026-12-09, the signed-in night test: a manager, Raf, merged the owner's player into his own). Said in the
  // Activity of every live Club either was on; its journal lets ↺ Un-merge put it back for 30 days.
  app.post('/players/merge', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const body = await t.input(c, ['fromPlayerId', 'intoPlayerId']);
    const d = h.deps(c);
    const from = isId(body.fromPlayerId) ? await currentPlayer(d.db, body.fromPlayerId) : null;
    const into = isId(body.intoPlayerId) ? await currentPlayer(d.db, body.intoPlayerId) : null;
    // (players the caller can't see answer as unknown ones)
    if (!from || !into || !(await canSeePlayer(d.db, who.actor, from.id)) || !(await canSeePlayer(d.db, who.actor, into.id))) throw notFound('player');
    if (from.id === into.id) throw invalidInput('intoPlayerId', 'Choose two different players.');
    const owner = (await ownsAllClubsOf(d.db, who.user.id, from.id)) && (await ownsAllClubsOf(d.db, who.user.id, into.id));
    if (!owner && !who.actor.siteManager) throw ownerOnly();
    if (!who.actor.siteManager && ((await playerLinked(d.db, from.id)) || (await playerLinked(d.db, into.id)))) {
      throw new ApiError(403, 'player_linked', "One of them is linked to an account or to a member's scoreboard name: only a super manager can merge them.");
    }
    const { outcome, id } = await mergePlayers(d.db, { from: from.id, into: into.id, actor: who.actor, now: d.now() });
    if (outcome === 'played_together') throw new ApiError(409, 'conflict', 'They played in the same game: they can’t be one person.');
    if (outcome === 'two_accounts') throw new ApiError(409, 'conflict', 'Each of them is linked to a different account: a super manager has to unlink one first.');
    if (outcome === 'gone' || !id) throw t.raced();
    const merge = await findMerge(d.db, id);
    for (const spaceId of merge ? await liveClubsOf(d.db, merge) : []) {
      await t.audit(c, { type: 'players_merged', spaceId, actorUserId: who.user.id, viaSiteManager: who.actor.siteManager && !owner, targetPlayerId: into.id, detail: `merge:${id}` });
      // (the kept player's "Changes to my record", in each of those Clubs - 2026-12-09, D4)
      await recordChange(d.db, { playerIds: [into.id], spaceId, gameId: null, kind: 'merged', actorUserId: who.user.id, role: owner ? 'owner' : 'super', refId: id, now: d.now() });
    }
    const settled = await settleRatings(d.db, d.now());
    const fresh = await currentPlayer(d.db, into.id);
    if (!fresh) throw t.raced();
    // (as the caller may see them now - their own Clubs only, unless they're the player or a super manager)
    const scope = (await historyScope(d.db, who.actor, fresh)) ?? [];
    return c.json({ player: await playerSummary(c, who, fresh, scope), mergeId: id, ratingsPending: !settled.done });
  });

  // POST /players/merge/:mergeId/undo - ↺ Un-merge, for 30 days (2026-12-09): the games the merge moved go back to the
  // old player - games recorded on the kept player since stay theirs -, the rosters and contact details as they were
  // wherever nothing changed them since, ratings worked out again. A super manager, or the owner of every Club the kept
  // player is on now.
  app.post('/players/merge/:mergeId/undo', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    await t.input(c, []);
    const d = h.deps(c);
    const mid = param(c, 'mergeId');
    const merge = isId(mid) ? await findMerge(d.db, mid) : null;
    // (a merge of players the caller can't see answers as an unknown one - the kept player as they are now)
    const keptNow = merge ? await currentPlayer(d.db, merge.into_player_id) : null;
    if (!merge || !keptNow || !(await canSeePlayer(d.db, who.actor, keptNow.id))) throw notFound('merge');
    if (merge.undone_at !== null) throw new ApiError(409, 'conflict', 'This merge was undone already.', { details: { reason: 'undone' } });
    if (keptNow.id !== merge.into_player_id) {
      throw new ApiError(409, 'conflict', 'The player kept was merged into another player since: un-merge that one first.', { details: { reason: 'merged_again' } });
    }
    if (merge.merged_at <= d.now() - MERGE_UNDO_MS) throw new ApiError(409, 'conflict', "This merge is more than 30 days old: it can't be undone any more.", { details: { reason: 'expired' } });
    const owner = await ownsAllClubsOf(d.db, who.user.id, merge.into_player_id);
    if (!owner && !who.actor.siteManager) throw ownerOnly();
    if ((await undoMerge(d.db, { merge, actor: who.actor, now: d.now() })) !== 'undone') throw t.raced();
    for (const spaceId of await liveClubsOf(d.db, merge)) {
      await t.audit(c, { type: 'players_unmerged', spaceId, actorUserId: who.user.id, viaSiteManager: who.actor.siteManager && !owner, targetPlayerId: merge.from_player_id, detail: `merge:${merge.id}` });
      // (both players' "Changes to my record" - 2026-12-09, D4)
      await recordChange(d.db, { playerIds: [merge.from_player_id, merge.into_player_id], spaceId, gameId: null, kind: 'unmerged', actorUserId: who.user.id, role: owner ? 'owner' : 'super', refId: merge.id, now: d.now() });
    }
    const settled = await settleRatings(d.db, d.now());
    const back = await currentPlayer(d.db, merge.from_player_id);
    const kept = await currentPlayer(d.db, merge.into_player_id);
    if (!back || !kept) throw t.raced();
    // (each as the caller may see them now)
    const seen = async (p: PlayerRow) => playerSummary(c, who, p, (await historyScope(d.db, who.actor, p)) ?? []);
    return c.json({ from: await seen(back), into: await seen(kept), ratingsPending: !settled.done });
  });

  // POST /players/:playerId/unlink - a super manager takes back an account's link to a player made by mistake.
  app.post('/players/:playerId/unlink', async (c) => {
    const who = await t.superManager(c);
    await t.input(c, []);
    const id = param(c, 'playerId');
    const player = isId(id) ? await currentPlayer(db(c), id) : null;
    if (!player || !player.user_id) throw notFound('player');
    if (!(await unlinkPlayer(db(c), player.id, now(c)))) throw t.raced();
    // (into the Activity of every Club the player is on - finding A7: an unlink seen only on /admin hid it from the
    // Clubs it changed)
    const clubs = await clubsOfPlayer(db(c), player.id);
    for (const spaceId of clubs.length ? clubs.map((k) => k.space_id) : [null]) {
      await t.audit(c, { type: 'player_account_unlinked', spaceId, actorUserId: who.user.id, viaSiteManager: true, targetUserId: player.user_id, targetPlayerId: player.id });
    }
    return c.json({ ok: true });
  });

  // ---- sessions ------------------------------------------------------------------------------

  // GET /spaces/:spaceId/sessions?cursor=&limit= - the Club's sessions, newest first. Members.
  app.get('/spaces/:spaceId/sessions', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'read');
    const limit = t.queryInt(c, 'limit', 50, 1, MAX_PAGE);
    const after = (await cursorOf(c, 'ns')) as [number, string] | null;
    const rows = await listSessions(db(c), a.space.id, after, limit);
    const last = rows[rows.length - 1];
    return c.json({ sessions: rows.map(sessionJson), cursor: rows.length === limit && last ? t.encodeCursor([last.started_at, last.id]) : null });
  });

  // POST /spaces/:spaceId/sessions { kind, label?, day?, startedAt? } - a new session (a 'day' one: that day's, found
  // or made). Owner, managers, super managers.
  app.post('/spaces/:spaceId/sessions', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'games');
    const body = await t.input(c, ['kind', 'label', 'day', 'startedAt']);
    const kinds = SESSION_KINDS.filter((k) => k !== 'import');
    if (typeof body.kind !== 'string' || !(kinds as readonly string[]).includes(body.kind)) throw invalidInput('kind', `kind is one of: ${kinds.join(', ')}.`);
    const kind = body.kind as SessionKind;
    // (a tournament or a league: an admin's to start - a day, a race or practice, a game starter's too)
    const sessionPerm = ADMIN_SESSION_KINDS.includes(kind) ? 'write' : 'games';
    t.need(a, sessionPerm);
    const label = optionalText(body, 'label', 80);
    const day = optionalDay(body, 'day');
    if (kind === 'day' && !day) throw invalidInput('day', 'A day session needs its day (YYYY-MM-DD).');
    const startedAt = body.startedAt === undefined ? now(c) : body.startedAt;
    if (!Number.isSafeInteger(startedAt) || (startedAt as number) < Date.UTC(2000, 0, 1) || (startedAt as number) > now(c) + 86_400_000) {
      throw invalidInput('startedAt', 'startedAt is a time (Unix ms) after 2000 and not in the future.');
    }
    const id = await createSession(db(c), { spaceId: a.space.id, kind, label, day: kind === 'day' ? day : day, startedAt: startedAt as number, actor: a.actor, now: now(c) });
    if (!id) {
      t.need(await t.access(c, who), sessionPerm);
      throw t.raced();
    }
    const s = await findSession(db(c), a.space.id, id);
    if (!s) throw t.raced();
    return c.json({ session: sessionJson(s) }, 201);
  });

  // GET /spaces/:spaceId/sessions/:sessionId?cursor=&limit= - one session and its games (newest first). Members.
  app.get('/spaces/:spaceId/sessions/:sessionId', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'read');
    const id = param(c, 'sessionId');
    const s = isId(id) ? await findSession(db(c), a.space.id, id) : null;
    if (!s) throw notFound('session');
    const limit = t.queryInt(c, 'limit', 100, 1, MAX_GAMES_PAGE);
    const after = (await cursorOf(c, 'nn')) as [number, number] | null;
    const rows = await listGames(db(c), { spaceId: a.space.id, sessionId: s.id, from: 0, to: ALL_TIME_TO, after, limit, includeVoided: false, includeHeld: t.can(a, 'games') });
    const last = rows[rows.length - 1];
    return c.json({
      session: sessionJson(s),
      games: await gamesJson(db(c), rows, gameView(a)),
      cursor: rows.length === limit && last ? t.encodeCursor([last.played_at, last.ord]) : null,
    });
  });

  // POST /spaces/:spaceId/sessions/:sessionId/update { label?, endedAt?, reason? } (null clears). Owner, managers, super
  // managers (a day's, a race's or practice: game starters too). 🌙 Close the night (2026-12-09, D1.1): endedAt on an
  // open session ends it - a day session's players linked to an account get "Your night at Club № ..." once (src/nights.ts),
  // and the Club's Activity says session_closed. Opening a closed night again (endedAt null) says why (`reason`, needed):
  // kept with the night's later changes, session_reopened.
  app.post('/spaces/:spaceId/sessions/:sessionId/update', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'games');
    const body = await t.input(c, ['label', 'endedAt', 'reason']);
    const id = param(c, 'sessionId');
    const s = isId(id) ? await findSession(db(c), a.space.id, id) : null;
    if (!s) throw notFound('session');
    const sessionPerm = ADMIN_SESSION_KINDS.includes(s.kind) ? 'write' : 'games';
    t.need(a, sessionPerm);
    const label = body.label === undefined ? undefined : body.label === null ? null : optionalText(body, 'label', 80);
    let endedAt: number | null | undefined;
    if (body.endedAt === undefined) endedAt = undefined;
    else if (body.endedAt === null) endedAt = null;
    else if (!Number.isSafeInteger(body.endedAt) || (body.endedAt as number) < s.started_at || (body.endedAt as number) > now(c) + 86_400_000) {
      throw invalidInput('endedAt', 'endedAt is a time (Unix ms) after the session started and not in the future.');
    } else endedAt = body.endedAt as number;
    const closing = endedAt !== undefined && endedAt !== null && s.ended_at === null;
    const reopening = endedAt === null && s.ended_at !== null;
    const reason = body.reason === undefined || body.reason === null || body.reason === '' ? null : readReason(body);
    if (reopening && !reason) throw invalidInput('reason', `Say why the night is opened again (1-${MAX_REASON} characters).`);
    if (!(await updateSession(db(c), { spaceId: a.space.id, sessionId: s.id, kind: s.kind, label, endedAt, actor: a.actor }))) {
      t.need(await t.access(c, who), sessionPerm);
      throw t.raced();
    }
    const d = h.deps(c);
    const via = t.viaSiteManager(a, sessionPerm);
    if (closing) {
      // (each player of the night linked to an account: "Your night at Club № ..." - once a night, sent after the answer)
      const queued = s.kind === 'day' ? await queueNightResults(d.db, s, d.now()) : 0;
      await t.audit(c, { type: 'session_closed', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: via, detail: `session:${s.id}` });
      if (queued) {
        await settleRatings(d.db, d.now());
        h.afterAnswer(c, 'sending email', async () => {
          await sendNightResults(d.db, d.config, d.email, d.now(), { sessionId: s.id });
        });
      }
    } else if (reopening) {
      await noteReopened(d.db, { spaceId: a.space.id, sessionId: s.id, actorUserId: who.user.id, reason: reason!, now: d.now() });
      await t.audit(c, { type: 'session_reopened', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: via, detail: `session:${s.id}` });
    }
    return c.json({ session: sessionJson((await findSession(db(c), a.space.id, s.id))!) });
  });

  // ---- games ---------------------------------------------------------------------------------

  /** A recorded game as stored: players by id with their names in this Club, the weight worked out here. */
  function prepare(g: GameInput, names: Map<string, string>, day: string, sessionId: string | null): PreparedGame {
    const details: Record<string, unknown> = { ...(g.details ?? {}) };
    if (g.league) details.league = g.league;
    const scores = (g.details?.scores ?? {}) as Record<string, number>;
    return {
      id: newId(),
      clientId: g.clientId,
      sessionId,
      day,
      playedAt: g.playedAt,
      gameType: g.gameType,
      gameLabel: g.gameLabel,
      unit: g.unit,
      target: g.target,
      isTeam: g.isTeam,
      rotating: g.rotatingTeams,
      raceId: g.raceId,
      raceTarget: g.raceTarget,
      wonRace: g.wonRace,
      raceCount: g.raceCount,
      mvpId: g.mvpId,
      durationMs: g.durationMs,
      ballsLeft: g.ballsLeftOnTable,
      pointsGap: g.pointsGapAtWin,
      skunk: g.skunk,
      weight: g.league ? leagueMatchWeight(g.league.format, g.league.scoreA, g.league.scoreB) : gameWeight(g.gameType, g.target, g.unit, own(GAME_TYPE_UNITS, g.gameType)),
      details: Object.keys(details).length ? JSON.stringify(details) : null,
      players: [
        ...g.winners.map((id) => ({ id, won: true, name: names.get(id)!, score: own(scores, id) })),
        ...g.losers.map((id) => ({ id, won: false, name: names.get(id)!, score: own(scores, id) })),
      ],
      timeZone: g.timeZone,
      tableId: g.tableId,
      rackNo: g.rackNo,
    };
  }

  /**
   * A Club's games are as big as they may be (SPACE_QUOTA_BYTES of games, besides its documents - security review
   * 2026-12-07: without it one account's Clubs could fill the whole database with games at the recording rate).
   */
  function gamesQuota(c: Ctx, outcome: { gamesBytes: number; adding: number }, message: string): ApiError {
    return new ApiError(413, 'quota_exceeded', message, {
      details: { quotaBytes: h.deps(c).config.spaceQuotaBytes, gamesBytes: outcome.gamesBytes, adding: outcome.adding },
    });
  }

  /** Who sees what of a game (gamesJson): the Club's owner, managers and super managers see who recorded it. */
  function gameView(a: Access): { seesPeople: boolean; me: string } {
    return { seesPeople: t.can(a, 'members'), me: a.user.id };
  }

  async function oneGame(c: Ctx, row: GameRow, a: Access) {
    return (await gamesJson(db(c), [row], gameView(a)))[0]!;
  }

  /** Audit rows for many games at once (a bulk take-back): one batch - a lost audit write never fails the change. */
  async function auditMany(c: Ctx, events: Array<Omit<SpaceEvent, 'ip'>>): Promise<void> {
    if (!events.length) return;
    const d = h.deps(c);
    try {
      await recordSpaceEvents(d.db, events.map((e) => ({ ...e, ip: d.clientIp })), d.now());
    } catch (err) {
      console.error('[accounts] space audit write failed:', err instanceof Error ? err.message : 'unknown error');
    }
  }

  // ---- ↩ who takes a game back (2026-12-09, the signed-in night test: Raf took back a rival's real losses; Gus, a 🎱
  // game starter, couldn't take back the rack he'd just scored by mistake) ----

  /** A take-back's reason from a body: required, 1-200 characters of plain text (the board sends a code: "board:undo"). */
  function readReason(body: JsonObject): string {
    if (body.reason === undefined || body.reason === null || body.reason === '') throw invalidInput('reason', `Say why the game is taken back (1-${MAX_REASON} characters).`);
    return optionalText(body, 'reason', MAX_REASON)!;
  }

  /**
   * Is the game from today's pool day: played under 12 hours ago, or - its device's time zone known - on the pool day
   * (5 a.m. to 5 a.m. there) it is now there, its session's day.
   */
  function fromToday(g: Pick<GameRow, 'played_at' | 'time_zone' | 'session_day'>, now: number): boolean {
    if (now - g.played_at < LATE_GAME_MS) return true;
    if (!g.time_zone) return false;
    return poolDay(now, g.time_zone) === (g.session_day ?? poolDay(g.played_at, g.time_zone));
  }

  type VoidPlan =
    | { kind: 'direct'; role: VoidRole; roles: readonly SpaceRole[]; ownOnly: boolean }
    | { kind: 'request'; role: 'manager' | 'starter'; needs: 'manager' | 'owner' };

  /**
   * How this caller's take-back of a game goes: done at once by the Club's owner or a super manager, whatever the game;
   * by a manager or a 🎱 game starter for a game they recorded themselves on today's pool day; anything else waits as a
   * request - a manager's for the owner, a game starter's for a manager. Null: not theirs at all (a player).
   */
  function voidPlan(a: Access, g: Pick<GameRow, 'recorded_by' | 'played_at' | 'time_zone' | 'session_day'>, now: number): VoidPlan | null {
    if (a.role === 'owner') return { kind: 'direct', role: 'owner', roles: ['owner'], ownOnly: false };
    if (a.actor.siteManager) return { kind: 'direct', role: 'super', roles: ['owner'], ownOnly: false };
    if (a.role === 'manager' || a.role === 'starter') {
      if (g.recorded_by === a.user.id && fromToday(g, now)) return { kind: 'direct', role: a.role, roles: [a.role], ownOnly: true };
      return { kind: 'request', role: a.role, needs: a.role === 'manager' ? 'owner' : 'manager' };
    }
    return null;
  }

  /** The requests this caller decides: the owner and super managers, all; a manager, the game starters'. */
  function decides(a: Access): Array<'manager' | 'owner'> {
    if (a.role === 'owner' || a.actor.siteManager) return ['manager', 'owner'];
    if (a.role === 'manager') return ['manager'];
    return [];
  }

  async function requestsJson(c: Ctx, a: Access, rows: VoidRequestRow[]) {
    const games = new Map((await gamesJson(db(c), await gamesByIds(db(c), rows.map((r) => r.game_id)), gameView(a))).map((g) => [g.id, g]));
    const names = await userNames(db(c), rows.map((r) => r.requested_by));
    // (✏️ a change of winner asked for: the sides it asks for, by the game's players' names - 2026-12-09, D1.4)
    const correctionJson = (r: VoidRequestRow) => {
      const k = parseCorrection(r.correction);
      const g = games.get(r.game_id);
      if (!k || !g) return null;
      const name = (id: string) => [...g.winners, ...g.losers].find((p) => p.playerId === id)?.name ?? '';
      return { winners: k.winners.map((id) => ({ playerId: id, name: name(id) })), losers: k.losers.map((id) => ({ playerId: id, name: name(id) })) };
    };
    return rows.map((r) => ({
      id: r.id,
      gameId: r.game_id,
      needs: r.needs,
      reason: r.reason,
      requesterRole: r.requester_role,
      requestedBy: r.requested_by ? { userId: r.requested_by, name: names.get(r.requested_by) ?? '' } : null,
      requestedAt: r.created_at,
      game: games.get(r.game_id) ?? null,
      correction: correctionJson(r),
    }));
  }

  // POST /spaces/:spaceId/games (a game record - docs/clubs-api.md) - a finished game, recorded by a manager's
  // device: 201 { game, ratingsPending }. The same game again - its clientId in this Club, or the same time and
  // players anywhere - is never stored twice: 200 { game, duplicate: true } (game: null when it's another Club's).
  // ⏳ Held for the Club's owner (game.held, 2026-12-09): one sent more than 12 hours after it was played ('late' - the
  // owner's and super managers' own aside), and a member's 61st of the hour ('burst' - super managers aside).
  app.post('/spaces/:spaceId/games', async (c) => {
    const who = await t.signedIn(c);
    await h.limit(c, ['clubGameIp', h.ipSubject(c)], ['clubGameUser', who.user.id]);
    const a = await t.access(c, who);
    t.need(a, 'games');
    const d = h.deps(c);
    const g = readGame(await h.body(c), d.now());
    // (2026-12-09, the signed-in night test: Raf's games dated weeks before the Club was made - for everyone; a backup's
    // old games go in with an import, which the owner approves)
    if (g.playedAt < a.space.created_at) {
      throw invalidInput('ts', `A game can't be dated before its Club existed (${msToTs(a.space.created_at)}): older games go in with an import of a backup.`);
    }
    if (g.playedAt < d.now() - MAX_LIVE_GAME_AGE_MS) {
      throw invalidInput('ts', 'A game more than 30 days old goes in with an import of the backup, not one by one.');
    }
    if (g.clientId) {
      const again = await findGameByClientId(d.db, a.space.id, g.clientId);
      if (again) return c.json({ game: await oneGame(c, again, a), duplicate: true }, 200);
    }
    const ids = [...g.winners, ...g.losers];
    const entries = new Map<string, string>();
    for (const id of ids) {
      const e = await rosterEntry(d.db, a.space.id, id);
      if (e) entries.set(id, e.name);
    }
    g.winners.forEach((id, i) => {
      if (!entries.has(id)) throw invalidInput(`winners[${i}]`, "That player isn't on this Club's roster.");
    });
    g.losers.forEach((id, i) => {
      if (!entries.has(id)) throw invalidInput(`losers[${i}]`, "That player isn't on this Club's roster.");
    });
    let session: SessionRow | null = null;
    if (g.sessionId) {
      session = await findSession(d.db, a.space.id, g.sessionId);
      if (!session) throw invalidInput('sessionId', 'There is no such session in this Club.');
    }
    // 🎱 Its table (2026-12-09, the owner: "clubs could have multiple tables but not share active players"): one of this
    // Club's (ended since is fine: a game sent late), and none of its players Playing at another table when it was
    // played - checked as of then, so a game sent late from a device's outbox isn't refused because a player has moved
    // tables since. A game without a table (an older app, a device that couldn't get one offline) isn't checked.
    if (g.tableId) {
      if (!(await findTable(d.db, a.space.id, g.tableId))) throw invalidInput('tableId', 'There is no such table in this Club.');
      const claims = await claimsElsewhere(d.db, a.space.id, g.tableId, ids, g.playedAt);
      if (claims.length) throw await playerAtOtherTable(d.db, a.space.id, claims, 'A player of this game was Playing at another table when it was played.');
    }
    const day = g.day ?? session?.day ?? poolDay(g.playedAt, 'UTC');
    const prepared = prepare(g, entries, day, session?.id ?? null);
    if ((await storageUsed(d.db, d.now())) + gameSize(prepared) > d.config.spacesTotalBytes) {
      throw new ApiError(507, 'storage_full', 'The online database is full. Nothing was written; please tell the site manager.');
    }
    // ⏳ (in a Club whose games count for ratings: a ⏳ or 🚫 Club's count for nothing anyway)
    let held: HeldKind | null = null;
    if (a.space.ratings_mode === 'counted' && !a.actor.siteManager) {
      if (a.role !== 'owner' && g.playedAt < d.now() - LATE_GAME_MS) held = 'late';
      else if ((await gamesRecordedSince(d.db, a.space.id, who.user.id, d.now() - HOUR_MS)) >= BURST_GAMES_PER_HOUR) held = 'burst';
    }
    const outcome = await insertGames(d.db, { spaceId: a.space.id, actor: a.actor, games: [prepared], source: 'live', importId: null, now: d.now(), maxBytes: d.config.spaceQuotaBytes, held });
    if (outcome.kind === 'not_on_roster') throw invalidInput('winners', "A player isn't on this Club's roster any more.");
    if (outcome.kind === 'full') throw t.limitReached('This Club has as many games as it can hold.');
    if (outcome.kind === 'quota') throw gamesQuota(c, outcome, 'This Club has no room for more games.');
    if (outcome.kind === 'not_allowed') {
      t.need(await t.access(c, who), 'games');
      throw t.raced();
    }
    // (C1.2, the signed-in night test: two devices on one live board scored Tony's rack twice - the second is refused
    // with the stored game's id, and its device takes its own rack back: "Tony's rack was already scored on another device")
    if (outcome.kind === 'duplicate') {
      throw new ApiError(409, 'duplicate', 'This rack was already scored on another device.', { details: { gameId: outcome.gameId } });
    }
    if (outcome.inserted.length === 0) {
      const same = (g.clientId ? await findGameByClientId(d.db, a.space.id, g.clientId) : null) ?? (await findGameByDedup(d.db, a.space.id, dedupKey(g.playedAt, g.winners, g.losers)));
      return c.json({ game: same ? await oneGame(c, same, a) : null, duplicate: true }, 200);
    }
    // (who recorded which game, and when it reached the server, in the Club's Activity - its players and date come from
    // the games row when the trail is read: src/game-events.ts)
    await t.audit(c, { type: 'game_recorded', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: t.viaSiteManager(a, 'games'), detail: `game:${prepared.id}` });
    // (2026-12-09, the end of the evening: a game dated before the pool day it was sent on - in the device's time zone,
    // else UTC - is a line of its players' "Changes to my record" (D4); one sent into a night already closed is kept
    // with that night's later changes (D1.1))
    const zone = g.timeZone ?? 'UTC';
    await d.db.batch([
      ...(poolDay(g.playedAt, zone) < poolDay(d.now(), zone)
        ? [gameChangeStatement(d.db, { gameId: prepared.id, spaceId: a.space.id, kind: 'backdated', actorUserId: who.user.id, role: roleWord(a), amount: 1, now: d.now() })]
        : []),
      nightChangesStatement(d.db, { gameIds: [prepared.id], kind: 'added', actorUserId: who.user.id, reason: null, now: d.now() }),
    ]);
    const settled = await settleRatings(d.db, d.now(), SETTLE_ON_RECORD);
    const row = await findGame(d.db, a.space.id, prepared.id);
    if (!row) throw t.raced();
    return c.json({ game: await oneGame(c, row, a), ratingsPending: !settled.done }, 201);
  });

  // GET /spaces/:spaceId/games?sessionId=&from=&to=&clientId=&voided=1&cursor=&limit= - the Club's games, newest
  // first. Members (voided games: the owner, managers and super managers).
  app.get('/spaces/:spaceId/games', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'read');
    const clientId = c.req.query('clientId');
    if (clientId !== undefined) {
      if (!/^[A-Za-z0-9._:-]{1,64}$/.test(clientId)) throw invalidInput('clientId', 'Not a client id.');
      const row = await findGameByClientId(db(c), a.space.id, clientId);
      const visible = row && (row.voided_at === null || t.can(a, 'write')) && (row.held === null || t.can(a, 'games'));
      return c.json({ games: visible ? await gamesJson(db(c), [row], gameView(a)) : [], cursor: null });
    }
    const sessionId = c.req.query('sessionId');
    if (sessionId !== undefined && !isId(sessionId)) throw invalidInput('sessionId', 'Not a session id.');
    const { from, to } = range(c);
    const limit = t.queryInt(c, 'limit', 100, 1, MAX_GAMES_PAGE);
    const after = (await cursorOf(c, 'nn')) as [number, number] | null;
    const includeVoided = c.req.query('voided') === '1' && t.can(a, 'write');
    // (⏳ held games: for those who record the Club's games - a player sees them once they count)
    const rows = await listGames(db(c), { spaceId: a.space.id, sessionId: sessionId ?? null, from, to, after, limit, includeVoided, includeHeld: t.can(a, 'games') });
    const last = rows[rows.length - 1];
    return c.json({ games: await gamesJson(db(c), rows, gameView(a)), cursor: rows.length === limit && last ? t.encodeCursor([last.played_at, last.ord]) : null });
  });

  // GET /spaces/:spaceId/games/:gameId - one game. Members (a voided one: the owner, managers, super managers; a ⏳ held
  // one: those who record games).
  app.get('/spaces/:spaceId/games/:gameId', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'read');
    const id = param(c, 'gameId');
    const row = isId(id) ? await findGame(db(c), a.space.id, id) : null;
    if (!row || (row.voided_at !== null && !t.can(a, 'write')) || (row.held !== null && !t.can(a, 'games'))) throw notFound('game');
    return c.json({ game: await oneGame(c, row, a) });
  });

  // POST /spaces/:spaceId/games/:gameId/void { reason } - takes a game back (the app's "take back a win"): it stops
  // counting at once and ratings are worked out again; kept, marked voided, with why and the role of whoever did it.
  // At once for the Club's owner and super managers (any game), and for a manager or a 🎱 game starter taking back a
  // game they recorded themselves on today's pool day (A4); anything else of theirs waits as a request: 202 { requested:
  // true, needs: 'owner' (a manager's) | 'manager' (a game starter's) }. Players: 403.
  app.post('/spaces/:spaceId/games/:gameId/void', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'games');
    const body = await t.input(c, ['reason']);
    const reason = readReason(body);
    const id = param(c, 'gameId');
    const row = isId(id) ? await findGame(db(c), a.space.id, id) : null;
    if (!row) throw notFound('game');
    if (row.voided_at !== null) throw new ApiError(409, 'conflict', 'This game was already taken back.');
    const d = h.deps(c);
    const plan = voidPlan(a, row, d.now());
    if (!plan) throw forbidden();
    if (plan.kind === 'request') {
      const asked = await requestVoids(d.db, { spaceId: a.space.id, gameIds: [row.id], actor: a.actor, role: plan.role, needs: plan.needs, reason, now: d.now() });
      const open = await openVoidRequest(d.db, a.space.id, row.id);
      if (!open) {
        t.need(await t.access(c, who), 'games');
        throw t.raced();
      }
      if (asked.length) await t.audit(c, { type: 'game_void_requested', spaceId: a.space.id, actorUserId: who.user.id, detail: `game:${row.id}` });
      return c.json({ requested: true, needs: open.needs }, 202);
    }
    const done = await voidGames(d.db, { spaceId: a.space.id, gameIds: [row.id], actor: a.actor, now: d.now(), reason, role: plan.role, roles: plan.roles, ownOnly: plan.ownOnly, record: true });
    if (!done.length) {
      t.need(await t.access(c, who), 'games');
      throw t.raced();
    }
    await t.audit(c, { type: 'game_voided', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: plan.role === 'super', detail: `game:${row.id}` });
    // (its night closed already: kept with the night's later changes - 2026-12-09, D1.1)
    await noteNightChanges(d.db, { gameIds: [row.id], kind: 'voided', actorUserId: who.user.id, reason, now: d.now() });
    const settled = await settleRatings(d.db, d.now());
    return c.json({ game: await oneGame(c, (await findGame(d.db, a.space.id, row.id))!, a), ratingsPending: !settled.done });
  });

  // POST /spaces/:spaceId/games/:gameId/change-winner { reason, winners, losers } - ✏️ Change winner… (2026-12-09, the
  // owner's D1.4: "a new route that voids the game (reason given) and records the corrected copy (same time, same
  // session, winners/losers swapped as picked). Same rights as a take-back"): every player of the game on one side,
  // once. Done at once by whoever may take the game back alone - 200 { game: the corrected copy, replaced, ratingsPending }
  // - else asked for like a take-back: 202 { requested: true, needs } (the approval makes the change). Each player gets
  // an "edited" line in "Changes to my record"; game_winner_changed in the Activity.
  app.post('/spaces/:spaceId/games/:gameId/change-winner', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'games');
    const body = await t.input(c, ['reason', 'winners', 'losers']);
    const reason = readReason(body);
    const id = param(c, 'gameId');
    const row = isId(id) ? await findGame(db(c), a.space.id, id) : null;
    if (!row) throw notFound('game');
    if (row.voided_at !== null) throw new ApiError(409, 'conflict', 'This game was already taken back.');
    const d = h.deps(c);
    const correction = readCorrection(body, (await playersOfGames(d.db, [row.id])).get(row.id) ?? []);
    const plan = voidPlan(a, row, d.now());
    if (!plan) throw forbidden();
    if (plan.kind === 'request') {
      const asked = await requestVoids(d.db, { spaceId: a.space.id, gameIds: [row.id], actor: a.actor, role: plan.role, needs: plan.needs, reason, now: d.now(), correction: JSON.stringify(correction) });
      const open = await openVoidRequest(d.db, a.space.id, row.id);
      if (!open) {
        t.need(await t.access(c, who), 'games');
        throw t.raced();
      }
      if (asked.length) await t.audit(c, { type: 'game_void_requested', spaceId: a.space.id, actorUserId: who.user.id, detail: `game:${row.id}` });
      return c.json({ requested: true, needs: open.needs }, 202);
    }
    const outcome = await changeWinner(d.db, { game: row, correction, actor: a.actor, reason, role: plan.role, roles: plan.roles, ownOnly: plan.ownOnly, now: d.now(), maxBytes: d.config.spaceQuotaBytes });
    const copyId = await changedOrThrow(c, who, outcome);
    await t.audit(c, { type: 'game_winner_changed', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: plan.role === 'super', detail: `game:${copyId}` });
    const settled = await settleRatings(d.db, d.now());
    return c.json({ game: await oneGame(c, (await findGame(d.db, a.space.id, copyId))!, a), replaced: row.id, ratingsPending: !settled.done });
  });

  /** A change of winner's outcome: the corrected copy's id, or the error it means. */
  async function changedOrThrow(c: Ctx, who: Who, outcome: ChangeWinnerOutcome): Promise<string> {
    if (outcome.kind === 'ok') return outcome.id;
    if (outcome.kind === 'full') throw t.limitReached('This Club has as many games as it can hold.');
    if (outcome.kind === 'quota') throw new ApiError(413, 'quota_exceeded', 'This Club has no room for more games.');
    if (outcome.kind === 'conflict') throw new ApiError(409, 'conflict', 'That result is stored already at that time: take this game back instead.');
    if (outcome.kind === 'taken') throw new ApiError(409, 'conflict', 'This game was taken back meanwhile.');
    t.need(await t.access(c, who), 'games');
    throw t.raced();
  }

  // POST /spaces/:spaceId/games/:gameId/update { ballsLeftOnTable?, skunk? } - what's typed in after the win (C4,
  // 2026-12-09: a game goes the moment it's won, its balls left and skunk follow as this update of the same game). Only
  // those two fields (null clears the balls left), on a game not taken back, of today's pool day (as a take-back's: under
  // 12 hours old, or the pool day of now in the zone it was sent with); by the account that recorded it, or the owner, a
  // manager or a super manager (checked again in the statement). The ratings don't move - the weight comes from the game
  // type, target and unit alone. 200 { game }. 403 (a player; someone else's game), 404, 409 conflict (taken back).
  app.post('/spaces/:spaceId/games/:gameId/update', async (c) => {
    const who = await t.signedIn(c);
    await h.limit(c, ['clubGameIp', h.ipSubject(c)], ['clubGameUser', who.user.id]);
    const a = await t.access(c, who);
    t.need(a, 'games');
    const body = await t.input(c, ['ballsLeftOnTable', 'skunk']);
    const id = param(c, 'gameId');
    const row = isId(id) ? await findGame(db(c), a.space.id, id) : null;
    if (!row) throw notFound('game');
    if (body.ballsLeftOnTable === undefined && body.skunk === undefined) throw invalidInput('ballsLeftOnTable', 'Send ballsLeftOnTable, skunk, or both.');
    const ballsLeft = body.ballsLeftOnTable === undefined ? undefined : body.ballsLeftOnTable === null ? null : optionalInt(body, 'ballsLeftOnTable', 0, rackBalls(row.game_type));
    const skunk = body.skunk === undefined ? undefined : (optionalBool(body, 'skunk') ?? false);
    if (row.voided_at !== null) throw new ApiError(409, 'conflict', 'This game was taken back.');
    const d = h.deps(c);
    if (row.recorded_by !== a.user.id && !t.can(a, 'write')) throw forbidden('Only whoever recorded this game, or a manager, can add its balls left.');
    if (!fromToday(row, d.now())) throw forbidden("A game's balls left are added on its own pool day.");
    if (!(await finishGame(d.db, { spaceId: a.space.id, gameId: row.id, actor: a.actor, ballsLeft, skunk }))) {
      t.need(await t.access(c, who), 'games');
      throw t.raced();
    }
    return c.json({ game: await oneGame(c, (await findGame(d.db, a.space.id, row.id))!, a) });
  });

  // POST /spaces/:spaceId/games/void-many { reason, dryRun?, gameIds?, sessionId?, recordedBy?, importId?,
  // beforeClubExisted?, sentAfter?, sentBefore? } - 🗑 a bulk take-back (A12.3: "Take back all N games" of a session;
  // 🧹 Clean up: by who recorded them, by backup, dated before the Club existed, sent between two times). The games
  // still counted that match every criterion given, at most 5,000. The owner and super managers take them all back; a
  // manager those he could take back alone (his own, today's), the rest become requests for the owner. One batch, one
  // ratings recompute. dryRun: the counts, nothing written. 200 { voided, requested, skipped, ratingsPending }.
  app.post('/spaces/:spaceId/games/void-many', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'write');
    const body = await t.input(c, ['reason', 'dryRun', 'gameIds', 'sessionId', 'recordedBy', 'importId', 'beforeClubExisted', 'sentAfter', 'sentBefore']);
    const dryRun = optionalBool(body, 'dryRun') ?? false;
    const pick = readGamePick(body, a.space.created_at);
    const reason = dryRun ? null : readReason(body);
    const d = h.deps(c);
    const rows = await gamesMatching(d.db, a.space.id, pick, MAX_VOID_MANY + 1);
    if (rows.length > MAX_VOID_MANY) throw invalidInput('gameIds', `That's more than ${MAX_VOID_MANY.toLocaleString('en')} games at once: narrow it down.`);
    const direct: string[] = [];
    const asks: string[] = [];
    let directPlan: Extract<VoidPlan, { kind: 'direct' }> | null = null;
    let askPlan: Extract<VoidPlan, { kind: 'request' }> | null = null;
    for (const g of rows) {
      const plan = voidPlan(a, g, d.now());
      if (!plan) continue;
      if (plan.kind === 'direct') {
        directPlan = plan;
        direct.push(g.id);
      } else {
        askPlan = plan;
        asks.push(g.id);
      }
    }
    if (dryRun) return c.json({ dryRun: true, games: rows.length, voided: direct.length, requested: asks.length, skipped: rows.length - direct.length - asks.length });
    const voided = directPlan
      ? await voidGames(d.db, { spaceId: a.space.id, gameIds: direct, actor: a.actor, now: d.now(), reason, role: directPlan.role, roles: directPlan.roles, ownOnly: directPlan.ownOnly, record: true })
      : [];
    const asked = askPlan ? await requestVoids(d.db, { spaceId: a.space.id, gameIds: asks, actor: a.actor, role: askPlan.role, needs: askPlan.needs, reason: reason!, now: d.now() }) : [];
    if (rows.length && !voided.length && !asked.length) t.need(await t.access(c, who), 'write');
    // (one game_voided per game - the Activity groups a run of them)
    await auditMany(c, [
      ...voided.map((id) => ({ type: 'game_voided' as const, spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: directPlan?.role === 'super', detail: `game:${id}` })),
      ...asked.map((id) => ({ type: 'game_void_requested' as const, spaceId: a.space.id, actorUserId: who.user.id, detail: `game:${id}` })),
    ]);
    // (those of a night closed already: kept with its later changes - 2026-12-09, D1.1)
    await noteNightChanges(d.db, { gameIds: voided, kind: 'voided', actorUserId: who.user.id, reason, now: d.now() });
    const settled = voided.length ? await settleRatings(d.db, d.now()) : { done: true };
    return c.json({ voided: voided.length, requested: asked.length, skipped: rows.length - voided.length - asked.length, ratingsPending: !settled.done });
  });

  /** void-many's criteria: at least one; each checked (a session or an import of this Club, an account id, times). */
  function readGamePick(body: JsonObject, clubCreatedAt: number): GamePick {
    const pick: GamePick = {};
    if (body.gameIds !== undefined) {
      if (!Array.isArray(body.gameIds) || body.gameIds.length === 0 || body.gameIds.length > MAX_VOID_MANY || !body.gameIds.every((x) => isId(x))) {
        throw invalidInput('gameIds', `gameIds lists 1 to ${MAX_VOID_MANY} game ids.`);
      }
      pick.gameIds = body.gameIds as string[];
    }
    if (body.sessionId !== undefined) pick.sessionId = optionalId(body, 'sessionId') ?? undefined;
    if (body.recordedBy !== undefined) pick.recordedBy = optionalId(body, 'recordedBy') ?? undefined;
    if (body.importId !== undefined) pick.importId = optionalId(body, 'importId') ?? undefined;
    const before = optionalBool(body, 'beforeClubExisted');
    if (before) pick.playedBefore = clubCreatedAt;
    const time = (field: 'sentAfter' | 'sentBefore') => {
      const v = body[field];
      if (v === undefined || v === null) return undefined;
      if (!Number.isSafeInteger(v) || (v as number) < 0) throw invalidInput(field, `${field} is a time (Unix ms).`);
      return v as number;
    };
    pick.sentAfter = time('sentAfter');
    pick.sentBefore = time('sentBefore');
    if (pick.sentAfter !== undefined && pick.sentBefore !== undefined && pick.sentBefore <= pick.sentAfter) throw invalidInput('sentBefore', 'sentBefore must be after sentAfter.');
    if (Object.values(pick).every((v) => v === undefined)) throw invalidInput('gameIds', 'Say which games: a session, who recorded them, a backup, before the Club existed, or when they were sent.');
    return pick;
  }

  // POST /spaces/:spaceId/games/:gameId/restore - ↺ puts a game taken back back: not voided any more, counted again as
  // the rules say (a ⏳ Club's or a ⏳ held game still doesn't), ratings worked out again. The owner and super managers.
  app.post('/spaces/:spaceId/games/:gameId/restore', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    if (!t.can(a, 'owner')) throw forbidden("Only the Club's owner or a super manager puts a game back.");
    const body = await t.input(c, ['reason']);
    const id = param(c, 'gameId');
    const row = isId(id) ? await findGame(db(c), a.space.id, id) : null;
    if (!row) throw notFound('game');
    if (row.voided_at === null) throw new ApiError(409, 'conflict', "This game wasn't taken back.");
    const d = h.deps(c);
    // (a game of a night closed already says why it's put back - "Later changes need a reason and are listed": 2026-12-09, D1.1)
    const reason = body.reason === undefined || body.reason === null || body.reason === '' ? null : readReason(body);
    if (!reason && (await gameNightClosed(d.db, row.id))) throw invalidInput('reason', `Its night is closed: say why the game is put back (1-${MAX_REASON} characters).`);
    if (!(await restoreGame(d.db, { spaceId: a.space.id, gameId: row.id, actor: a.actor, now: d.now(), role: a.role === 'owner' ? 'owner' : 'super', reason }))) {
      t.need(await t.access(c, who), 'owner');
      throw t.raced();
    }
    await noteNightChanges(d.db, { gameIds: [row.id], kind: 'restored', actorUserId: who.user.id, reason, now: d.now() });
    await t.audit(c, { type: 'game_restored', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: t.viaSiteManager(a, 'owner'), detail: `game:${row.id}` });
    const settled = await settleRatings(d.db, d.now());
    return c.json({ game: await oneGame(c, (await findGame(d.db, a.space.id, row.id))!, a), ratingsPending: !settled.done });
  });

  // ---- take-backs waiting for an answer ----

  // GET /spaces/:spaceId/void-requests - the take-backs this caller decides, oldest first: the owner and super managers
  // every one, a manager the game starters'. 200 { requests: [{ id, gameId, needs, reason, requesterRole, requestedBy,
  // requestedAt, game }] }. Game starters and players: 403.
  app.get('/spaces/:spaceId/void-requests', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'write');
    return c.json({ requests: await requestsJson(c, a, await openVoidRequests(db(c), a.space.id, decides(a))) });
  });

  /** The waiting request in the path, as this caller may decide it - 404 when it isn't waiting (or isn't this Club's), 403 when it's the owner's. */
  async function requestToDecide(c: Ctx, a: Access): Promise<VoidRequestRow> {
    const id = param(c, 'requestId');
    const r = isId(id) ? await findVoidRequest(db(c), a.space.id, id) : null;
    if (!r || r.status !== 'pending') throw notFound('request');
    if (!decides(a).includes(r.needs)) throw forbidden("Only the Club's owner or a super manager answers a manager's request.");
    return r;
  }

  // POST /spaces/:spaceId/void-requests/:requestId/approve - "Take back": the game is taken back, with the requester's
  // reason. 200 { game, ratingsPending }. 404 (answered already, or the game was taken back meanwhile), 403.
  app.post('/spaces/:spaceId/void-requests/:requestId/approve', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'write');
    await t.input(c, []);
    const r = await requestToDecide(c, a);
    const d = h.deps(c);
    const role: VoidRole = a.role === 'owner' ? 'owner' : a.actor.siteManager ? 'super' : 'manager';
    // ✏️ a change of winner asked for (2026-12-09, D1.4): allowed, the change is made - the corrected copy answered
    const correction = parseCorrection(r.correction);
    if (correction) {
      const game = await findGame(d.db, a.space.id, r.game_id);
      if (!game || game.voided_at !== null) throw notFound('request');
      // (the game's players as they are now - a merge since can have changed them: asked again then)
      const players = (await playersOfGames(d.db, [game.id])).get(game.id) ?? [];
      const ids = new Set(players.map((p) => p.player_id));
      const asked = [...correction.winners, ...correction.losers];
      if (asked.length !== ids.size || !asked.every((pid) => ids.has(pid))) throw new ApiError(409, 'conflict', "The game's players changed since this was asked: ask again.");
      const outcome = await changeWinner(d.db, {
        game,
        correction,
        actor: a.actor,
        reason: r.reason,
        role,
        roles: r.needs === 'owner' ? ['owner'] : ['owner', 'manager'],
        ownOnly: false,
        requestStatus: 'approved',
        now: d.now(),
        maxBytes: d.config.spaceQuotaBytes,
      });
      const copyId = await changedOrThrow(c, who, outcome);
      await t.audit(c, { type: 'game_void_approved', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: role === 'super', detail: `game:${r.game_id}` });
      await t.audit(c, { type: 'game_winner_changed', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: role === 'super', detail: `game:${copyId}` });
      const settled = await settleRatings(d.db, d.now());
      return c.json({ game: await oneGame(c, (await findGame(d.db, a.space.id, copyId))!, a), replaced: r.game_id, ratingsPending: !settled.done });
    }
    const done = await voidGames(d.db, {
      spaceId: a.space.id,
      gameIds: [r.game_id],
      actor: a.actor,
      now: d.now(),
      reason: r.reason,
      role,
      roles: r.needs === 'owner' ? ['owner'] : ['owner', 'manager'],
      ownOnly: false,
      record: true,
      requestStatus: 'approved',
    });
    if (!done.length) {
      t.need(await t.access(c, who), 'write');
      if (!(await openVoidRequest(d.db, a.space.id, r.game_id))) throw notFound('request');
      throw t.raced();
    }
    await t.audit(c, { type: 'game_void_approved', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: role === 'super', detail: `game:${r.game_id}` });
    await noteNightChanges(d.db, { gameIds: [r.game_id], kind: 'voided', actorUserId: who.user.id, reason: r.reason, now: d.now() });
    const settled = await settleRatings(d.db, d.now());
    return c.json({ game: await oneGame(c, (await findGame(d.db, a.space.id, r.game_id))!, a), ratingsPending: !settled.done });
  });

  // POST /spaces/:spaceId/void-requests/:requestId/decline - "Keep it": the game stays as it is. 200 { ok: true }.
  app.post('/spaces/:spaceId/void-requests/:requestId/decline', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'write');
    await t.input(c, []);
    const r = await requestToDecide(c, a);
    const d = h.deps(c);
    if (!(await declineVoidRequest(d.db, { spaceId: a.space.id, requestId: r.id, actor: a.actor, roles: r.needs === 'owner' ? ['owner'] : ['owner', 'manager'], now: d.now() }))) {
      t.need(await t.access(c, who), 'write');
      throw notFound('request');
    }
    await t.audit(c, { type: 'game_void_declined', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: t.viaSiteManager(a, 'write'), detail: `game:${r.game_id}` });
    return c.json({ ok: true });
  });

  // ---- ⏳ games held for the Club's owner (late, a burst, a backup - 2026-12-09) ----

  /** Which held games a body names: gameIds (the late and burst ones as listed, ≤ 200) or importId (one backup's) - one of them. */
  function readHeldPick(body: JsonObject): HeldPick {
    if ((body.gameIds === undefined) === (body.importId === undefined)) throw invalidInput('gameIds', 'Give gameIds (the late games listed) or importId (one backup) - one of them.');
    if (body.importId !== undefined) {
      if (!isId(body.importId)) throw invalidInput('importId', 'Not an import id.');
      return { importId: body.importId };
    }
    if (!Array.isArray(body.gameIds) || body.gameIds.length === 0 || body.gameIds.length > MAX_HELD_LISTED || !body.gameIds.every((x) => isId(x))) {
      throw invalidInput('gameIds', `gameIds lists 1 to ${MAX_HELD_LISTED} game ids.`);
    }
    return { gameIds: body.gameIds as string[] };
  }

  function heldOwner(a: Access): void {
    if (!t.can(a, 'owner')) throw forbidden("Only the Club's owner or a super manager decides on games waiting for them.");
  }

  async function importsJson(c: Ctx, rows: HeldImportRow[]) {
    const names = await userNames(db(c), rows.map((i) => i.recorded_by));
    return rows.map((i) => ({
      importId: i.import_id,
      uploadedBy: i.recorded_by ? { userId: i.recorded_by, name: names.get(i.recorded_by) ?? '' } : null,
      games: i.games,
      held: i.held,
      firstPlayedAt: i.first_at,
      lastPlayedAt: i.last_at,
      sentAt: i.sent_at,
    }));
  }

  // GET /spaces/:spaceId/held-games - ⏳ what waits for the owner: { late: [game] (late and burst ones, oldest sent
  // first, ≤ 200), imports: [{ importId, uploadedBy, games, held, firstPlayedAt, lastPlayedAt, sentAt }] }. The owner
  // and super managers (403 for the others).
  app.get('/spaces/:spaceId/held-games', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const a = await t.access(c, who);
    heldOwner(a);
    const late = await heldGames(db(c), a.space.id, MAX_HELD_LISTED);
    return c.json({ late: await gamesJson(db(c), late, gameView(a)), imports: await importsJson(c, await clubImports(db(c), a.space.id, true)) });
  });

  // GET /spaces/:spaceId/game-imports - the backups merged into the Club (games not taken back), for 🧹 Clean up's
  // "from a backup": { imports: [{ importId, uploadedBy, games, held, firstPlayedAt, lastPlayedAt, sentAt }] }. The
  // owner, managers and super managers.
  app.get('/spaces/:spaceId/game-imports', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'write');
    return c.json({ imports: await importsJson(c, await clubImports(db(c), a.space.id, false)) });
  });

  // POST /spaces/:spaceId/held-games/count { gameIds } | { importId } - ⏳ Count them: they count from now on (as the
  // rules say), ratings worked out again. 200 { counted, ratingsPending }.
  app.post('/spaces/:spaceId/held-games/count', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    heldOwner(a);
    const pick = readHeldPick(await t.input(c, ['gameIds', 'importId']));
    const d = h.deps(c);
    const counted = await countHeldGames(d.db, { spaceId: a.space.id, pick, actor: a.actor });
    if (counted) await t.audit(c, { type: 'held_games_counted', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: t.viaSiteManager(a, 'owner'), detail: 'importId' in pick ? `import:${pick.importId}` : `games:${counted}` });
    const settled = await settleRatings(d.db, d.now());
    return c.json({ counted, ratingsPending: !settled.done });
  });

  // POST /spaces/:spaceId/held-games/take-back { gameIds } | { importId } - ⏳ Take them back: voided, with the reason
  // "held:late" / "held:burst" / "held:import". 200 { takenBack, ratingsPending }.
  app.post('/spaces/:spaceId/held-games/take-back', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    heldOwner(a);
    const pick = readHeldPick(await t.input(c, ['gameIds', 'importId']));
    const d = h.deps(c);
    const ids = await heldGameIds(d.db, a.space.id, pick);
    // (no "Changes to my record" lines: a game that waited never counted on anyone's record)
    const done = await voidGames(d.db, { spaceId: a.space.id, gameIds: ids, actor: a.actor, now: d.now(), reason: null, role: a.role === 'owner' ? 'owner' : 'super', roles: ['owner'], ownOnly: false, record: false });
    if (done.length) await t.audit(c, { type: 'held_games_taken_back', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: t.viaSiteManager(a, 'owner'), detail: 'importId' in pick ? `import:${pick.importId}` : `games:${done.length}` });
    const settled = await settleRatings(d.db, d.now());
    return c.json({ takenBack: done.length, ratingsPending: !settled.done });
  });

  // ---- the Leaderboard -----------------------------------------------------------------------

  // A Leaderboard over these Clubs' games in [from, to): games, wins, losses, win rate, races won, skunks, how dominant
  // their wins were, the one rating, and - games=1 - each one's games as js/lib/leaderboard-methods.js reads them ({ ts,
  // won, opp: the opponents' rating now, names }). `own`: one Club's own ratings (`club`, and the opponents' ratings
  // with them); null - 🏛 Every Club - the one rating alone. Players: everyone with a game there, plus the active
  // roster(s) at zero.
  async function leaderboardOver(c: Ctx, spaceIds: string[], own: Map<string, { rating: number; games: number }> | null) {
    const { from, to } = range(c);
    const withGames = c.req.query('games') === '1';
    const rows = spaceIds.length ? await leaderboardRows(db(c), spaceIds, from, to) : [];
    const names = spaceIds.length ? await rosterNamesIn(db(c), spaceIds) : new Map<string, { name: string; active: boolean }>();
    const ids = new Set<string>([...rows.map((r) => r.player_id), ...[...names].filter(([, m]) => m.active).map(([id]) => id)]);
    const ratings = await ratingsOf(db(c), [...ids]);
    let methodGames: Map<string, Array<{ ts: string; won: boolean; opp: number | null; names: string[] }>> | null = null;
    let truncated = false;
    const gameNames = new Map<string, string>();
    if (spaceIds.length && (withGames || rows.some((r) => !names.has(r.player_id)))) {
      const games = await clubGamesWithPlayers(db(c), spaceIds, from, to, MAX_METHOD_GAMES);
      truncated = games.length === MAX_METHOD_GAMES;
      for (const g of games) for (const p of g.players) if (!gameNames.has(p.player_id)) gameNames.set(p.player_id, p.name);
      if (withGames) {
        const oppRatings = own ?? (await ratingsOf(db(c), [...new Set(games.flatMap((g) => g.players.map((p) => p.player_id)))]));
        const ratingNow = (id: string) => oppRatings.get(id)?.rating ?? DEFAULT_RATING;
        methodGames = new Map();
        for (const g of [...games].reverse()) {
          for (const p of g.players) {
            const opp = g.players.filter((o) => o.won !== p.won);
            const list = methodGames.get(p.player_id) ?? [];
            list.push({
              ts: msToTs(g.played_at),
              won: p.won === 1,
              opp: opp.length ? opp.reduce((s, o) => s + ratingNow(o.player_id), 0) / opp.length : null,
              names: opp.map((o) => o.name),
            });
            methodGames.set(p.player_id, list);
          }
        }
      }
    }
    const byId = new Map(rows.map((r) => [r.player_id, r]));
    // (one Club's Leaderboard: "(was Denis)" for a week after a rename there - finding A13)
    const was = spaceIds.length === 1 ? await wasNames(db(c), spaceIds[0]!, [...ids], now(c)) : new Map<string, string>();
    const players = [...ids].map((id) => {
      const r = byId.get(id);
      const rt = ratings.get(id);
      const ownRt = own?.get(id);
      const games = r?.games ?? 0;
      const wins = r?.wins ?? 0;
      return {
        playerId: id,
        name: names.get(id)?.name ?? gameNames.get(id) ?? null,
        ...(was.has(id) ? { wasName: was.get(id) } : {}),
        active: names.get(id)?.active ?? false,
        games,
        wins,
        losses: games - wins,
        winRate: games ? wins / games : 0,
        ...ratingJson(rt?.rating ?? null, rt?.games ?? null),
        onboarded: (rt?.games ?? 0) >= ONBOARDED_GAMES,
        ...(own ? { club: { ...ratingJson(ownRt?.rating ?? null, ownRt?.games ?? null), onboarded: (ownRt?.games ?? 0) >= ONBOARDED_GAMES } } : {}),
        racesWon: r?.races_won ?? 0,
        skunkWins: r?.skunk_wins ?? 0,
        avgDominanceRatio: r?.dominance ?? 0,
        lastPlayedAt: r?.last_played ?? null,
        ...(methodGames ? { methodGames: methodGames.get(id) ?? [] } : {}),
      };
    });
    const ranked = (p: (typeof players)[number]) => p.club?.rating ?? p.rating;
    players.sort((x, y) => ranked(y) - ranked(x) || y.games - x.games || (x.name ?? '').localeCompare(y.name ?? ''));
    return c.json({ from, to, players, ...(withGames ? { methodGamesTruncated: truncated } : {}) });
  }

  // GET /spaces/:spaceId/leaderboard?from=&to=&games=1 - the Club's players over its own games (decision 3), with
  // `club`: the Club's own rating (its games alone, all of them before `to` - clubOnlyRatings; 2026-12-07, the owner:
  // "the leaderboard by Club ... should use the score, events and performances of the players when they were
  // performing in the Club"), the methods' opponents at it. Members. The app ranks them with its chosen method.
  app.get('/spaces/:spaceId/leaderboard', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'read');
    return leaderboardOver(c, [a.space.id], await clubOnlyRatings(db(c), a.space.id, range(c).to));
  });

  // GET /leaderboard?from=&to=&games=1 - 🏛 Every Club (2026-12-07, the owner: "i also need a everyclub option"): the
  // games of every live Club the caller is a member of (any role) together, the one rating (every Club's games, as
  // each player's page has it); each player's name on the first of those rosters they joined. Anyone signed in: no
  // Club, nobody.
  app.get('/leaderboard', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const mine = await listMySpaces(db(c), who.user.id);
    return leaderboardOver(c, mine.map((s) => s.id), null);
  });

  // ---- imports -------------------------------------------------------------------------------

  async function myImportOr404(c: Ctx, who: Who): Promise<ImportRow> {
    const id = param(c, 'importId');
    const row = isId(id) ? await myImport(db(c), id, who.user.id) : null;
    if (!row) throw notFound('import');
    return row;
  }

  // POST /imports { label?, timeZone? } - starts staging a local backup (a temporary Club nobody sees as a Club):
  // 201 { import }. At most 3 staged at once per person. Owners and managers of a Club, and super managers, only (A6.3,
  // 2026-12-09: anyone signed in could, and an import's automatic matches look players up by email and phone).
  app.post('/imports', async (c) => {
    const who = await t.signedIn(c);
    if (!who.actor.siteManager && !(await managesAnyClub(db(c), who.user.id))) {
      throw forbidden('Only the owner or a manager of a Club can import a backup.');
    }
    await h.limit(c, ['importCreateUser', who.user.id]);
    const body = await t.input(c, ['label', 'timeZone']);
    const label = optionalText(body, 'label', 80);
    const timeZone = body.timeZone === undefined || body.timeZone === null ? 'UTC' : cleanTimeZone(body.timeZone);
    if (!timeZone) throw invalidInput('timeZone', 'timeZone is an IANA time zone, e.g. "America/Toronto".');
    const id = await createImport(db(c), { userId: who.user.id, label, timeZone, now: now(c) });
    if (!id) throw t.limitReached('You have 3 imports waiting already: merge or discard one first.');
    await t.audit(c, { type: 'import_created', spaceId: null, actorUserId: who.user.id, detail: `import:${id}` });
    return c.json({ import: importJson((await myImport(db(c), id, who.user.id))!, { players: 0, games: 0, first: null, last: null }) }, 201);
  });

  // GET /imports - my imports (staged, merged or discarded; newest first).
  app.get('/imports', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    return c.json({ imports: (await myImports(db(c), who.user.id)).map((i) => importJson(i)) });
  });

  // POST /imports/:importId/batches { contacts?, gameHistory?, playerStats?, leagues?, roster? } - one part of the
  // backup (1 MiB at most; its shape checked before it is parsed). 200 { import, added: { games, players }, skipped }.
  app.post('/imports/:importId/batches', async (c) => {
    const who = await t.signedIn(c);
    await h.limit(c, ['importBatchUser', who.user.id]);
    const imp = await myImportOr404(c, who);
    if (imp.status !== 'uploading' || imp.expires_at <= now(c)) throw new ApiError(409, 'conflict', 'This import was merged, discarded or has expired.');
    const text = await c.req.text();
    const problem = jsonShapeProblem(text, MAX_IMPORT_BATCH_DEPTH, MAX_IMPORT_BATCH_CONTAINERS);
    if (problem) throw invalidInput('body', problem === 'too_deep' ? 'This part is nested too deeply.' : 'Too many objects in one part: send smaller parts.');
    const body = parseJsonObject(text);
    allowOnly(body, ['contacts', 'gameHistory', 'playerStats', 'leagues', 'roster']);
    const d = h.deps(c);
    const parsed = parseImportBatch(body, d.now(), imp.time_zone);
    const outcome = await stageBatch(d.db, { importId: imp.id, userId: who.user.id, batch: parsed, now: d.now() });
    switch (outcome.kind) {
      case 'gone':
        throw new ApiError(409, 'conflict', 'This import was merged, discarded or has expired.');
      case 'too_many_players':
        throw t.limitReached(`An import holds at most ${MAX_IMPORT_PLAYERS} players.`);
      case 'too_many_games':
        throw t.limitReached('An import holds at most 50,000 games.');
      case 'too_big':
        throw new ApiError(413, 'payload_too_large', 'This import is as big as one can be (25 MiB staged).');
      case 'too_many_batches':
        throw t.limitReached('An import takes at most 400 parts.');
      case 'ok':
        break;
    }
    if (outcome.kind !== 'ok') throw t.raced();
    if ((await storageUsed(d.db, d.now())) > d.config.spacesTotalBytes) {
      await discardImport(d.db, imp.id, who.user.id, d.now());
      throw new ApiError(507, 'storage_full', 'The online database is full; the import was discarded. Please tell the site manager.');
    }
    const fresh = (await myImport(d.db, imp.id, who.user.id))!;
    return c.json({ import: importJson(fresh, await importCounts(d.db, imp.id)), added: { games: outcome.newGames, players: outcome.players }, skipped: outcome.skipped });
  });

  /**
   * The automatic matches still to look up for an import - within the uploader's daily allowance (per account and per
   * IP: one per contact pair), all of them or none; the rest wait for the next look.
   */
  async function lookUpAutomatic(c: Ctx, who: Who, importId: string): Promise<void> {
    const d = h.deps(c);
    const rules = d.rateLimits ?? RATE_LIMITS;
    await checkAutoMatches(d.db, importId, async (n) => {
      if (!(await hitRateLimit(d.db, 'importMatchIp', h.ipSubject(c), d.now(), rules, n)).allowed) return false;
      return (await hitRateLimit(d.db, 'importMatchUser', who.user.id, d.now(), rules, n)).allowed;
    });
  }

  /** The suggestions for an import: each imported player's candidates and automatic match, and the uploader's Clubs. */
  async function suggestions(c: Ctx, who: Who, imp: ImportRow) {
    const d = h.deps(c);
    await lookUpAutomatic(c, who, imp.id);
    const players = await importPlayers(d.db, imp.id);
    const rosters = await managedRosters(d.db, who.user.id);
    const auto = new Map(players.filter((p) => p.auto_player_id).map((p) => [p.name_key, p.auto_player_id!]));
    const visibleIds = new Set(rosters.map((r) => r.player_id));
    const byPlayer = new Map<string, VisibleRosterRow[]>();
    for (const r of rosters) byPlayer.set(r.player_id, [...(byPlayer.get(r.player_id) ?? []), r]);
    const candidatesOf = (p: ImportPlayerRow) => {
      const found = new Map<string, Set<string>>();
      const note = (id: string, how: string) => found.set(id, (found.get(id) ?? new Set()).add(how));
      for (const r of rosters) {
        if (p.email_norm && r.email_norm === p.email_norm) note(r.player_id, 'email');
        if (p.phone_norm && r.phone_norm === p.phone_norm) note(r.player_id, 'phone');
        // (their name in that Club - the uploader's own - never display_name, which another Club may have given)
        if (r.name_key === p.name_key) note(r.player_id, 'name');
      }
      return found;
    };
    const clubs = new Map<string, { id: string; name: string; serial: string | null; matched: Set<string> }>();
    for (const r of rosters) if (!clubs.has(r.space_id)) clubs.set(r.space_id, { id: r.space_id, name: r.space_name, serial: formatSerial(r.serial), matched: new Set() });
    // (an automatic match who plays in a Club the uploader doesn't manage: "a player with this email exists - ask to add
    // them?" - merged, their place waits for their Accept; nothing else about them - A6.3, 2026-12-09)
    const askToAdd = new Set<string>();
    if (!who.actor.siteManager) {
      for (const id of new Set(auto.values())) if ((await clubsNotManagedBy(d.db, who.user.id, id, '')).length) askToAdd.add(id);
    }
    const out = players.map((p) => {
      const found = candidatesOf(p);
      const autoId = auto.get(p.name_key) ?? null;
      if (autoId && visibleIds.has(autoId)) found.set(autoId, new Set([...(found.get(autoId) ?? []), 'email', 'phone']));
      // the Clubs where this imported player already plays (an automatic match or a candidate on their roster)
      const ids = new Set([...found.keys(), ...(autoId ? [autoId] : [])]);
      for (const id of ids) for (const r of byPlayer.get(id) ?? []) if (p.games > 0) clubs.get(r.space_id)?.matched.add(p.name_key);
      return {
        key: p.name_key,
        name: p.name,
        games: p.games,
        contact: { email: p.email_norm, phone: p.phone_norm },
        mappedPlayerId: p.mapped_player_id,
        automatic: autoId ? { playerId: autoId, visible: visibleIds.has(autoId), askToAdd: askToAdd.has(autoId) } : null,
        candidates: [...found].map(([id, how]) => {
          const places = byPlayer.get(id) ?? [];
          return {
            playerId: id,
            name: places[0]?.name ?? null,
            match: [...how],
            clubs: places.map((r) => ({ id: r.space_id, name: r.space_name, serial: formatSerial(r.serial), playerName: r.name, active: r.active === 1 })),
          };
        }),
      };
    });
    const playing = players.filter((p) => p.games > 0).length;
    const clubList = [...clubs.values()]
      .filter((x) => x.matched.size > 0)
      .map((x) => ({ id: x.id, name: x.name, serial: x.serial, matched: x.matched.size, of: playing }))
      .sort((x, y) => y.matched - x.matched || x.name.localeCompare(y.name));
    return { players: out, clubs: clubList };
  }

  // GET /imports/:importId - the staged import with its suggestions (only the person who uploaded it).
  app.get('/imports/:importId', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const imp = await myImportOr404(c, who);
    const counts = await importCounts(db(c), imp.id);
    if (imp.status !== 'uploading') return c.json({ import: importJson(imp, counts), players: [], clubs: [] });
    return c.json({ import: importJson(imp, counts), ...(await suggestions(c, who, imp)) });
  });

  // POST /imports/:importId/discard - drops a staged import.
  app.post('/imports/:importId/discard', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    await t.input(c, []);
    const imp = await myImportOr404(c, who);
    if (!(await discardImport(db(c), imp.id, who.user.id, now(c)))) throw new ApiError(409, 'conflict', 'This import was merged or discarded already.');
    await t.audit(c, { type: 'import_discarded', spaceId: null, actorUserId: who.user.id, detail: `import:${imp.id}` });
    return c.json({ ok: true });
  });

  // POST /imports/:importId/merge { spaceId | newClubName, players: [{ key, playerId } | { key, new: true }, name?] } -
  // the games go into one of my Clubs (owner or manager; a super manager: any) or a new Club (named, with a serial),
  // with their original dates, sessions by day, duplicates skipped; ratings are worked out again. Every imported
  // player with games is mapped: to a player I may see (or their automatic match), or new. A retry carries on where
  // a failed attempt stopped (players made once, games never twice).
  app.post('/imports/:importId/merge', async (c) => {
    const who = await t.signedIn(c);
    await h.limit(c, ['importMergeUser', who.user.id]);
    const imp = await myImportOr404(c, who);
    if (imp.status !== 'uploading' || imp.expires_at <= now(c)) throw new ApiError(409, 'conflict', 'This import was merged, discarded or has expired.');
    const body = await t.input(c, ['spaceId', 'newClubName', 'players']);
    const d = h.deps(c);
    if ((body.spaceId === undefined) === (body.newClubName === undefined)) throw invalidInput('spaceId', 'Give spaceId (one of your Clubs) or newClubName - one of them.');
    await lookUpAutomatic(c, who, imp.id);
    const staged = await importPlayers(d.db, imp.id);
    const byKey = new Map(staged.map((p) => [p.name_key, p]));
    if (!Array.isArray(body.players) || body.players.length > MAX_IMPORT_PLAYERS) throw invalidInput('players', 'players maps each imported player to a player or "new".');
    // The mapping, checked before anything is written (the automatic matches as the suggestions showed them).
    const auto = new Map(staged.filter((p) => p.auto_player_id).map((p) => [p.name_key, p.auto_player_id!]));
    const plan = new Map<string, { kind: 'new'; name: string } | { kind: 'existing'; id: string; name: string | null }>();
    for (const [i, raw] of (body.players as unknown[]).entries()) {
      const at = `players[${i}]`;
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw invalidInput(at, 'Each entry is { key, playerId } or { key, new: true }.');
      const e = raw as JsonObject;
      for (const k of Object.keys(e)) if (!['key', 'playerId', 'new', 'name'].includes(k)) throw invalidInput(`${at}.${k.slice(0, 40)}`, `Unexpected field "${k.slice(0, 40)}".`);
      const key = typeof e.key === 'string' ? e.key : null;
      const p = key ? byKey.get(key) : undefined;
      if (!key || !p) throw invalidInput(`${at}.key`, 'Not one of this import’s players.');
      if (plan.has(key)) throw invalidInput(`${at}.key`, 'The same imported player twice.');
      const name = e.name === undefined || e.name === null ? null : cleanName(e.name);
      if (e.name !== undefined && e.name !== null && name === null) throw invalidInput(`${at}.name`, 'A name is 1-80 characters of plain text.');
      if (e.new === true && e.playerId === undefined) {
        plan.set(key, { kind: 'new', name: name ?? p.name });
      } else if (e.new === undefined && isId(e.playerId)) {
        const player = await currentPlayer(d.db, e.playerId);
        const allowed = player && (auto.get(key) === player.id || (await canSeePlayer(d.db, who.actor, player.id)));
        if (!player || !allowed) throw invalidInput(`${at}.playerId`, 'Not a player you can choose: pick one of the candidates, or new.');
        plan.set(key, { kind: 'existing', id: player.id, name });
      } else {
        throw invalidInput(at, 'Each entry is { key, playerId } or { key, new: true }.');
      }
    }
    const missing = staged.filter((p) => p.games > 0 && !plan.has(p.name_key));
    if (missing.length) throw invalidInput('players', `Every imported player with games needs a choice - ${missing.length} missing (e.g. "${missing[0]!.name}").`);
    // The target Club: one of mine, or a new one (made once: a retry reuses it).
    let spaceId: string;
    let createdClub = false;
    if (body.spaceId !== undefined) {
      if (!isSpaceId(body.spaceId)) throw invalidInput('spaceId', 'Choose one of your Clubs.');
      const a = await t.access(c, who, { spaceId: body.spaceId });
      t.need(a, 'write');
      spaceId = a.space.id;
    } else {
      const clubName = readSpaceName(body, 'newClubName');
      const reuse = imp.target_space_id ? await t.access(c, who, { spaceId: imp.target_space_id }).catch(() => null) : null;
      if (reuse && t.can(reuse, 'write')) spaceId = reuse.space.id;
      else {
        if (!(await t.mayCreateClub(c, who))) throw t.cannotCreateClub();
        if ((await countMemberships(d.db, who.user.id)) >= MAX_MEMBERSHIPS_PER_USER) throw t.limitReached(`You are in ${MAX_MEMBERSHIPS_PER_USER} Clubs already. Leave one first.`);
        await h.limit(c, ['spaceCreateIp', h.ipSubject(c)], ['spaceCreateUser', who.user.id]);
        const id = await createSpace(d.db, { name: clubName, userId: who.user.id, now: d.now(), maxOwned: d.config.maxSpacesPerUser, ratingsMode: t.newClubRatingsMode(d.config, who) });
        if (!id) throw t.limitReached(`You can own at most ${d.config.maxSpacesPerUser} Clubs (deleted ones you made count until they are purged). Delete or hand one over first.`);
        await setImportTarget(d.db, imp.id, who.user.id, id);
        await t.audit(c, { type: 'space_created', spaceId: id, actorUserId: who.user.id, detail: `import:${imp.id}` });
        spaceId = id;
        createdClub = true;
      }
    }
    const a = await t.access(c, who, { spaceId });
    t.need(a, 'write');
    // Names on the target roster: a player already there keeps theirs; the others take the one chosen (or imported).
    const current = await roster(d.db, spaceId, true);
    const onRosterById = new Map(current.map((r) => [r.player_id, r]));
    const takenBy = new Map(current.filter((r) => r.active === 1).map((r) => [nameKey(r.name), r.player_id]));
    // (🔤 the names active there, and those this backup puts on: never one that looks like another - src/name-lookalikes.ts)
    const activeNames = current.filter((r) => r.active === 1).map((r) => ({ id: r.player_id, name: r.name, stored: true }));
    const created: Array<{ key: string; id: string; name: string; email: string | null; phone: string | null }> = [];
    const mapped: Array<{ key: string; id: string }> = [];
    const rosterRows: Array<{ id: string; name: string; nameKey: string; pending?: boolean }> = [];
    const map = new Map<string, { id: string; name: string }>();
    // (⏳ players of Clubs the uploader doesn't manage - their automatic match: on the roster once they accept, as when
    // added one by one; a ⏳ Club waiting for approval takes none of them - A6, 2026-12-09)
    const waiting: Array<{ id: string; others: string[]; auto: boolean }> = [];
    for (const [key, choice] of plan) {
      const p = byKey.get(key)!;
      // A retry reuses the player an earlier attempt made for a "new" one - only while it's still one this uploader
      // may choose (security review 2026-12-07: a merge of players in between can point the kept mapping at a player
      // of Clubs the uploader doesn't manage, who would then join their roster without email or phone); else a new one.
      let reused: string | null = null;
      if (choice.kind === 'new' && p.mapped_player_id) {
        const earlier = await currentPlayer(d.db, p.mapped_player_id);
        if (earlier && (auto.get(key) === earlier.id || (await canSeePlayer(d.db, who.actor, earlier.id)))) reused = earlier.id;
      }
      const id = choice.kind === 'existing' ? choice.id : (reused ?? newId());
      const there = onRosterById.get(id);
      const rosterName = there ? there.name : choice.kind === 'new' ? choice.name : (choice.name ?? p.name);
      if (!there || there.active === 0) {
        const holder = takenBy.get(nameKey(rosterName));
        if (holder && holder !== id) {
          const i = (body.players as JsonObject[]).findIndex((e) => e.key === key);
          throw new ApiError(409, 'conflict', `"${rosterName}" is another player's name in that Club: map them to that player, or give a name.`, { field: `players[${i}].name` });
        }
        // (🔤 2026-12-09: a new name with a word mixing alphabets, or one that looks like another active player's there -
        // "Zое looks like Zoe" - refused, recorded in that Club's Activity: give that player a name)
        const at = `players[${(body.players as JsonObject[]).findIndex((e) => e.key === key)}].name`;
        const like = activeNames.find((r) => r.id !== id && looksAlike(rosterName, r.name));
        if (like) {
          await refusedName(c, a, 'lookalike', 'write', like.stored ? like.id : null);
          throw lookalikeError(rosterName, like.name, at);
        }
        if (!there && mixedScriptWord(rosterName) !== null) {
          await refusedName(c, a, 'mixed', 'write', null);
          throw mixedScriptsError(at);
        }
        activeNames.push({ id, name: rosterName, stored: false });
        takenBy.set(nameKey(rosterName), id);
        let pending = false;
        if (choice.kind === 'existing' && !there && !a.actor.siteManager) {
          const others = await otherClubsOf(d.db, id, spaceId);
          if (others.length && a.space.ratings_mode === 'pending') {
            throw new ApiError(403, 'club_pending_approval', "That Club waits for a super manager's approval: until then it can't take players who play in other Clubs - map them as new players.");
          }
          pending = others.length > 0 && (await clubsNotManagedBy(d.db, who.user.id, id, spaceId)).length > 0;
          if (pending) waiting.push({ id, others, auto: auto.get(key) === id });
        }
        rosterRows.push({ id, name: rosterName, nameKey: nameKey(rosterName), pending });
      }
      if (choice.kind === 'new' && !reused) created.push({ key, id, name: choice.name, email: p.email_norm, phone: p.phone_norm });
      else mapped.push({ key, id });
      map.set(key, { id, name: rosterName });
    }
    if (!(await applyPlayerMapping(d.db, { importId: imp.id, spaceId, actor: a.actor, now: d.now(), created, mapped, roster: rosterRows }))) {
      t.need(await t.access(c, who, { spaceId }), 'write');
      throw t.raced();
    }
    for (const w of waiting) {
      await t.audit(c, { type: 'roster_request_created', spaceId, actorUserId: who.user.id, targetPlayerId: w.id, detail: w.auto ? 'auto' : 'existing' });
      for (const other of w.others) await t.audit(c, { type: 'roster_request_created', spaceId: other, actorUserId: who.user.id, targetPlayerId: w.id, detail: `from:${spaceId}` });
    }
    // (each player the backup made, in the Club's Activity - 2026-12-09, the signed-in night test: Raf's backup brought
    // in made-up players nobody saw arrive)
    await auditMany(c, created.map((p) => ({ type: 'club_player_added' as const, spaceId, actorUserId: who.user.id, viaSiteManager: t.viaSiteManager(a, 'write'), targetPlayerId: p.id, detail: 'import' })));
    // ⏳ A backup merged into a Club whose games count waits for its owner (2026-12-09, the signed-in night test: Raf's
    // fake backup moved real players' ratings) - unless the owner or a super manager merges it, and only their first of
    // the day there (A10: "1 backup merge a day into a counted Club without owner review"). A Club the import made is
    // the uploader's own.
    let held: HeldKind | null = null;
    if (!createdClub && a.space.ratings_mode === 'counted') {
      if (a.role !== 'owner' && !a.actor.siteManager) held = 'import';
      else if ((await ownMergesSince(d.db, spaceId, d.now() - DAY_MS, imp.id)) > 0) held = 'import';
    }
    // The games, a page at a time (oldest first): their day sessions, duplicates skipped - and none dated after the
    // upload began (a backup is of games already played: one "from the future" is made up).
    let added = 0;
    let duplicates = 0;
    let skipped = 0;
    let afterUpload = 0;
    let after = -1;
    const mergeStartedAt = d.now();
    for (;;) {
      const page = await stagedGames(d.db, imp.id, after, 1000);
      if (page.length === 0) break;
      after = page[page.length - 1]!.ts;
      const games: PreparedGame[] = [];
      for (const s of page) {
        if (s.ts > imp.created_at) {
          afterUpload += 1;
          continue;
        }
        const g = preparedFromStaged(s, map);
        if (typeof g === 'string') skipped += 1;
        else games.push(g);
      }
      const bytes = games.reduce((sum, g) => sum + gameSize(g), 0);
      if ((await storageUsed(d.db, d.now())) + bytes > d.config.spacesTotalBytes) {
        throw new ApiError(507, 'storage_full', 'The online database is full; the import stopped part way (merging again carries on). Please tell the site manager.');
      }
      const outcome = await insertGames(d.db, { spaceId, actor: a.actor, games, source: 'import', importId: imp.id, now: d.now(), maxBytes: d.config.spaceQuotaBytes, held });
      if (outcome.kind === 'full') throw t.limitReached('That Club has as many games as it can hold; the import stopped part way.');
      if (outcome.kind === 'quota') throw gamesQuota(c, outcome, 'That Club has no room for more games; the import stopped part way.');
      if (outcome.kind === 'not_allowed') {
        t.need(await t.access(c, who, { spaceId }), 'write');
        throw t.raced();
      }
      // (the C1.2 duplicate rule is a live game's: an import never meets it)
      if (outcome.kind === 'not_on_roster' || outcome.kind === 'duplicate') throw t.raced();
      added += outcome.inserted.length;
      duplicates += games.length - outcome.inserted.length;
    }
    // (heldForOwner: ⏳ the games wait in the owner's "Imports to approve"; gamesAfterUpload: dated after the upload began - dropped)
    const result = {
      spaceId,
      gamesAdded: added,
      duplicatesSkipped: duplicates,
      gamesSkipped: skipped,
      gamesAfterUpload: afterUpload,
      playersNew: created.length,
      playersMatched: mapped.length,
      newClub: createdClub,
      heldForOwner: held !== null,
    };
    // (each player's games from the backup - played before today's pool day - one line of their "Changes to my record":
    // 2026-12-09, D4 "games added with a date before tonight")
    if (added) {
      await importChangesStatement(d.db, {
        spaceId,
        importId: imp.id,
        actorUserId: who.user.id,
        role: roleWord(a),
        since: mergeStartedAt,
        before: poolDayStartMs(d.now(), cleanTimeZone(imp.time_zone) ?? 'UTC'),
        now: d.now(),
      }).run();
    }
    await finishImport(d.db, { importId: imp.id, userId: who.user.id, spaceId, result, now: d.now() });
    await t.audit(c, { type: 'import_merged', spaceId, actorUserId: who.user.id, viaSiteManager: t.viaSiteManager(a, 'write'), detail: `import:${imp.id}` });
    const settled = await settleRatings(d.db, d.now());
    const space = await t.access(c, who, { spaceId });
    return c.json({ ...result, serial: formatSerial(space.space.serial), ratingsPending: !settled.done });
  });

  // ---- super managers ------------------------------------------------------------------------

  // GET /admin/super-managers - every super manager (the ADMIN_EMAILS one(s) and those named), with whether their
  // rights are on (an account named but without its "Forgot password" proof yet isn't).
  app.get('/admin/super-managers', async (c) => {
    await t.superManager(c);
    const config = h.deps(c).config;
    const rows = await listSuperManagers(db(c));
    return c.json({
      superManagers: rows.map((r) => ({
        userId: r.user_id,
        email: r.email,
        name: r.name,
        source: r.source,
        namedBy: r.named_by ? { userId: r.named_by, email: r.named_by_email } : null,
        namedAt: r.named_at,
        active: superManagerActive(config, r),
        setupNeeded: r.email_verified_at !== null && r.disabled_at === null && r.password_reset_at === null,
      })),
    });
  });

  const NAMED = 'If that address belongs to a confirmed account, it is a super manager now (its rights switch on once its password has been set with "Forgot password").';

  // POST /admin/super-managers { email } - names another super manager: an existing, confirmed account. The same
  // answer whether or not the address has one.
  app.post('/admin/super-managers', async (c) => {
    const who = await t.superManager(c);
    await h.limit(c, ['superManagerNameUser', who.user.id]);
    const body = await t.input(c, ['email']);
    const email = readEmail(body, 'email');
    const named = await nameSuperManager(db(c), email, who.user.id, now(c));
    if (named) await t.audit(c, { type: 'super_manager_named', spaceId: null, actorUserId: who.user.id, viaSiteManager: true, targetUserId: named });
    return c.json({ ok: true, message: NAMED }, 202);
  });

  // POST /admin/super-managers/:userId/remove - removes a named super manager; never one from ADMIN_EMAILS, never
  // the last one whose rights are on.
  app.post('/admin/super-managers/:userId/remove', async (c) => {
    const who = await t.superManager(c);
    await t.input(c, []);
    const id = param(c, 'userId');
    if (!isId(id)) throw notFound('super manager');
    const outcome = await removeSuperManager(db(c), h.deps(c).config, id);
    if (outcome === 'not_found') throw notFound('super manager');
    if (outcome === 'env') throw new ApiError(409, 'conflict', "This super manager comes from the site's settings (ADMIN_EMAILS): take the address out there.");
    if (outcome === 'last') throw new ApiError(409, 'conflict', 'This is the last super manager: name another one first.');
    await t.audit(c, { type: 'super_manager_removed', spaceId: null, actorUserId: who.user.id, viaSiteManager: true, targetUserId: id });
    return c.json({ ok: true });
  });

  // GET /admin/players?q=&cursor=&limit= - 🌐 every Club's players together (2026-12-08, the owner: super admins
  // "have access to all teams, players and their info, they can edit and use all the tools across all clubs. they
  // also can manage all clubs together"): each once, with their contact details, rating and the Clubs they play in
  // (the name they have there). Super managers only. A player's details change through any of their Clubs
  // (POST /spaces/:spaceId/players/:playerId/update - a super manager may in every Club).
  app.get('/admin/players', async (c) => {
    await t.superManager(c);
    const q = (c.req.query('q') ?? '').trim().slice(0, 80);
    const limit = t.queryInt(c, 'limit', 100, 1, 200);
    const after = t.decodeCursor(c, 'ss') as [string, string] | null;
    // (the filters of 👥 Every player - 2026-12-09: a Club, no contact, no games, added in the last 24 h)
    const clubParam = c.req.query('club') ?? '';
    const club = isSpaceId(clubParam) ? clubParam : null;
    const flag = (name: string) => c.req.query(name) === '1';
    const since = flag('recent') ? now(c) - 24 * 60 * 60 * 1000 : null;
    const { players, clubs } = await adminListPlayers(db(c), { q, after, limit, club, noContact: flag('noContact'), noGames: flag('noGames'), since });
    const byPlayer = new Map<string, AdminPlayerClubRow[]>();
    for (const r of clubs) byPlayer.set(r.player_id, [...(byPlayer.get(r.player_id) ?? []), r]);
    const last = players[players.length - 1];
    return c.json({
      players: players.map((p) => ({
        playerId: p.id,
        name: p.display_name,
        contact: { email: p.email_norm, phone: p.phone_norm },
        hasAccount: p.user_id !== null,
        rating: p.rating,
        games: p.games ?? 0,
        clubs: (byPlayer.get(p.id) ?? []).map((r) => ({ id: r.space_id, name: r.space_name, serial: formatSerial(r.serial), rosterName: r.name, active: r.active === 1 })),
        addedAt: p.created_at,
        addedBy: p.added_by_name || p.added_by_email || null,
      })),
      cursor: players.length === limit && last ? t.encodeCursor([last.name_key, last.id]) : null,
    });
  });

  // POST /admin/ratings/settle - works out any rating moves still to do (a long replay left for later), now.
  app.post('/admin/ratings/settle', async (c) => {
    await t.superManager(c);
    await t.input(c, []);
    const out = await settleRatings(db(c), now(c));
    return c.json(out);
  });

  // GET /admin/ratings/check - replays every counted game with js/lib/rating.js and compares with what is stored
  // (reads every game: a check, not for every day).
  app.get('/admin/ratings/check', async (c) => {
    await t.superManager(c);
    const games = await countedGamesForReplay(db(c));
    const replayed = replayRatings(games);
    const stored = await storedRatings(db(c));
    const differences: string[] = [];
    for (const [id, entry] of Object.entries(replayed.ratings)) {
      const s = stored.ratings.get(id);
      if (!s || s.rating !== entry.rating || s.games !== entry.gamesPlayed) differences.push(`player ${id}: stored ${s?.rating}/${s?.games}, replayed ${entry.rating}/${entry.gamesPlayed}`);
    }
    replayed.games.forEach((g, i) => {
      const id = games[i]!.id;
      for (const ch of g.changes) {
        const m = stored.moves.get(id)?.get(ch.key);
        if (!m || m.after !== ch.rating || m.delta !== ch.delta) differences.push(`game ${id} player ${ch.key}: stored ${m?.after}, replayed ${ch.rating}`);
      }
    });
    return c.json({ ok: differences.length === 0, games: games.length, players: Object.keys(replayed.ratings).length, differences: differences.slice(0, 50) });
  });
}
