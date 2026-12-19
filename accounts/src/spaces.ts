// The spaces API: the "online database" mode of the full version. A space is what the app and the owner
// call a SESSION - a named, shared dataset (one group's players, games and history, e.g. "Tuesday
// 8-Ball at Joe's"). `sessions` is the sign-in table, so the code and the paths say "space".
// Contract for the pages and the app: docs/sessions-api.md.
//
// Mounted by app.ts under /api/account:
//   /spaces/...  signed-in users with a confirmed email; what each may do comes from their role in the
//                space, read from the database on every request (owner / manager / player), or from
//                being a site manager (ADMIN_EMAILS + a confirmed email);
//   /admin/...   site managers only.
//
// Rules every route here keeps:
//   * nothing about who may do what comes from the request: not a role, not an owner, not a space id
//     in a body (bodies with unexpected fields are refused). Space ids come from the path and are
//     checked against the signed-in user's membership;
//   * someone who can't see a space gets 404, whether it exists or not, deleted or not;
//   * a member whose role doesn't allow something gets 403;
//   * writes that depend on a role check it again in their own SQL (src/space-store.ts).
import { Buffer } from 'node:buffer';
import type { Hono } from 'hono';
import type { AppEnv, Ctx, Deps } from './app.ts';
import type { Config } from './config.ts';
import type { SqlDatabase } from './db.ts';
import { formatInviteCode, isId, isSpaceId, isWellFormedToken, newToken, normaliseInviteCode, sha256Hex } from './crypto.ts';
import { clubWaitingEmail, inviteRequestEmail, managerRequestEmail, spaceInviteEmail, starterNamedEmail } from './email.ts';
import { ApiError, forbidden, invalidInput, notFound, rateLimited } from './errors.ts';
import { hitRateLimit, RATE_LIMITS, type RateLimitBucket } from './rate-limit.ts';
import {
  clubPlayersImpact,
  createRosterPlayer,
  formatSerial,
  graveyardOfClub,
  graveyardStatements,
  NameTakenError,
  parseSerial,
  restoreGraveyardOfClub,
} from './club-store.ts';
import { clubFlagReports, ratingsChanges, reopenFlag, reviewFlag, type FlagReport, type RatingsChange } from './club-flags.ts';
import { linkMemberToNewPlayer, linkMembershipToOwnPlayer } from './player-identity.ts';
import { settleRatings } from './club-ratings.ts';
import { nameKey, optionalText } from './club-validate.ts';
import { lookalikeError, mixedScriptsError, mixedScriptWord, rosterLookalike } from './name-lookalikes.ts';
import { registerClubRoutes } from './clubs.ts';
import { enrichEvents, type EventOut } from './event-extras.ts';
import { ACTIVITY_KINDS, gamesRecordedBy, readKinds, type EventFilter } from './activity.ts';
import { MAX_IMPORT_BATCH_BODY_BYTES, MAX_IMPORT_MERGE_BODY_BYTES } from './club-import.ts';
import { activeSuperManagerEmails, isSuperManager, superManagerSetupNeeded } from './super-managers.ts';
import {
  acceptHandover,
  countAllowanceUsed,
  dropHandover,
  handoverOf,
  handoversFor,
  offerHandover,
  acceptInvite,
  acceptInviteRequest,
  addressInviteRequest,
  cancelInviteRequest,
  countInviteRequestAttempt,
  createInviteRequest,
  declineInviteRequest,
  findInviteRequestForManager,
  findSessionManagerByEmail,
  inviteRequestAttempts,
  inviteRequestEmailHash,
  invitesToJoin,
  joinWithCode,
  listMyInviteRequests,
  managedSpaces,
  MAX_INVITE_REQUESTS_PER_PAIR,
  mySpace,
  type MySpaceRow,
  adminFindAccounts,
  adminFindSpace,
  adminListManagers,
  adminListSpaces,
  adminPendingManagerRequests,
  adminUserSpaces,
  approveRequest,
  cancelRequest,
  changedDocs,
  countMembers,
  adminOfAClub,
  countMemberships,
  countPendingInvites,
  countPendingRequests,
  createRequest,
  createSpace,
  declineInvite,
  denyRequest,
  docMeta,
  docValues,
  findInviteForEmail,
  findInviteInSpace,
  findRequest,
  findSpaceByInviteCode,
  findSpaceWithRole,
  isPrivateDocKey,
  isBoardDocKey,
  isStarterDocKey,
  isStarterDocPart,
  joinNoticeCounts,
  joinNotices,
  markJoinsSeen,
  noNewClubs,
  ownedCountedClubs,
  ownsPendingClub,
  setAccountDisabled,
  setJoinApproval,
  setNoNewClubs,
  wasRemovedSinceCode,
  leaveSpace,
  listInvitesForEmail,
  listMyRequests,
  listMySpaces,
  listSpaceEvents,
  MAX_DOC_VALUE_BYTES,
  MAX_MEMBERS_PER_SPACE,
  MAX_MEMBERSHIPS_PER_USER,
  MAX_PENDING_INVITES_PER_SPACE,
  MAX_PENDING_REQUESTS_PER_SPACE,
  memberRole,
  pendingInvites,
  pendingRequests,
  memberOnRoster,
  myPendingRequestsIn,
  adminUserRosterOnly,
  playerNameOf,
  PlayerNameTakenError,
  PURGE_AFTER_MS,
  recordSpaceEvent,
  regenerateInviteCode,
  removeMember,
  removePlayerLink,
  renameSpace,
  restoreSpace,
  setRatingsMode,
  purgeSpaceNow,
  revokeInvite,
  setMemberRole,
  setPlayerLink,
  softDeleteSpace,
  spaceMembers,
  upsertInvite,
  utf8Bytes,
  writeDocs,
  type Actor,
  type DocMeta,
  type DocOp,
  type DocWithValue,
  type InviteRow,
  type RequestKind,
  type RequestRow,
  type SpaceEvent,
  type SpaceEventView,
  type SpaceRole,
  type SpaceRow,
} from './space-store.ts';
import { deleteUserSessions, retirePasswordResets, type SessionWithUser, type UserRow } from './store.ts';
import {
  allowOnly,
  docKeyProblem,
  jsonShapeProblem,
  parseJsonObject,
  readChoice,
  readEmail,
  readOptionalPlayerName,
  readPlayerName,
  readPlayerNameAsTyped,
  readSpaceName,
  DOC_KEY,
  type JsonObject,
} from './validate.ts';

/** What app.ts lends these routes (its session, rate-limit and email helpers). */
export interface RouteHelpers {
  deps(c: Ctx): Deps;
  body(c: Ctx): Promise<JsonObject>;
  requireSession(c: Ctx): Promise<SessionWithUser>;
  limit(c: Ctx, ...checks: Array<[RateLimitBucket, string]>): Promise<void>;
  ipSubject(c: Ctx): string;
  /** The caller's IPv6 /48 for the per-network limits (null for IPv4). */
  netSubject(c: Ctx): string | null;
  afterAnswer(c: Ctx, what: string, task: () => Promise<void>): void;
}

// ---- limits ----------------------------------------------------------------------------------

export const MAX_WRITE_OPS = 100;
export const MAX_GET_KEYS = 100;
/** A write batch's body: up to 100 documents, together at most 8 MiB. */
export const MAX_WRITE_BODY_BYTES = 8 * 1024 * 1024;
const MAX_GET_BODY_BYTES = 64 * 1024;
const DEFAULT_BODY_BYTES = 16 * 1024;
/** Values in one answer (changes, get, a write's conflicts) stop after about this many bytes (at least one is always sent). */
export const ANSWER_VALUE_BUDGET = 6_000_000;
const CONFLICT_VALUE_BUDGET = 4_000_000;
export const MAX_CHANGES_LIMIT = 500;
export const MAX_CHANGES_LIMIT_NO_VALUES = 2000;
const MAX_PAGE = 100;
/** SQLite's (and D1's) JSON nesting limit: json_valid refuses a value nested deeper. */
export const MAX_VALUE_DEPTH = 1000;
/** Objects and arrays in one write body, counted before parsing (~30 MB parsed at most; real data has far fewer). */
export const MAX_WRITE_CONTAINERS = 500_000;

/** The body-size limit app.ts applies to a path (a document write or an import batch may be big; nothing else is). */
export function bodyLimitFor(path: string): number {
  if (/\/spaces\/[^/]+\/docs\/write$/.test(path)) return MAX_WRITE_BODY_BYTES;
  if (/\/spaces\/[^/]+\/docs\/get$/.test(path)) return MAX_GET_BODY_BYTES;
  if (/\/imports\/[^/]+\/batches$/.test(path)) return MAX_IMPORT_BATCH_BODY_BYTES;
  if (/\/imports\/[^/]+\/merge$/.test(path)) return MAX_IMPORT_MERGE_BODY_BYTES;
  return DEFAULT_BODY_BYTES;
}

// ---- who is asking ---------------------------------------------------------------------------

type SiteManagerFields = Pick<UserRow, 'email' | 'email_verified_at' | 'disabled_at' | 'password_reset_at'>;

/** An enabled, confirmed account whose address is in ADMIN_EMAILS (site manager or not yet: see below). */
function hasAdminAddress(config: Config, user: SiteManagerFields): boolean {
  return user.email_verified_at !== null && user.disabled_at === null && config.adminEmails.includes(user.email.toLowerCase());
}

/**
 * A site manager: an enabled account whose CONFIRMED email is in ADMIN_EMAILS, and whose password was
 * set through an emailed reset link ("Forgot password" once). Nothing a client sends can make anyone one.
 *
 * Why the reset: anyone can sign up with the admin's address and choose the password; if the real owner
 * then presses "Confirm my email" in the message they get, the account is confirmed but someone else
 * knows its password (pre-hijacking). A reset proves the mailbox AND gives the password to whoever reads
 * it, signing everyone else out (security review 2026-12-06).
 */
export function isSiteManager(config: Config, user: SiteManagerFields): boolean {
  return hasAdminAddress(config, user) && user.password_reset_at !== null;
}

/** The ADMIN_EMAILS address before its reset: told only to that account (GET /me), so /admin can say how. */
export function siteManagerSetupNeeded(config: Config, user: SiteManagerFields): boolean {
  return hasAdminAddress(config, user) && user.password_reset_at === null;
}
// (Since Clubs part 2 the rule that decides is src/super-managers.ts isSuperManager: the same ADMIN_EMAILS rule,
// plus the super managers named in the database. isSiteManager stays the environment's half of it.)

export interface Who {
  user: UserRow;
  /** actor.siteManager: a super manager (the code's older word for one). */
  actor: Actor;
}

export interface Access extends Who {
  space: SpaceRow;
  /** The user's own role; null for a site manager who isn't a member. */
  role: SpaceRole | null;
}

/**
 * What each role may do; site managers (super admins) may do everything. The owner, 2026-12-08: "super admins,
 * admins, game starters, players" - per Club: the owner and its managers are its admins, 'starter' its 🎱 game
 * starters ("can start games, ask to join clubs"), 'player' its players ("players can play": they see it).
 */
const PERMS = {
  read: ['owner', 'manager', 'starter', 'player'],
  /** reading and writing managers-only documents (keys starting "private:" - PRIVATE_DOC_PREFIX): contacts, camera samples */
  private: ['owner', 'manager'],
  /** 🎱 a game: recording it, the Club's (not managers-only) documents, a day's or a race's session, a new name to play */
  games: ['owner', 'manager', 'starter'],
  /** the rest of the Club's data: voiding a game, imports, tournaments and leagues, roster names */
  write: ['owner', 'manager'],
  /** players: their requests to join, their invitations, removing them, roster links, the invite code */
  members: ['owner', 'manager'],
  /** managers: naming and removing them, their requests and invitations */
  managers: ['owner'],
  /** rename, transfer, delete */
  owner: ['owner'],
} as const satisfies Record<string, readonly SpaceRole[]>;
type Perm = keyof typeof PERMS;

function byRole(role: SpaceRole | null, perm: Perm): boolean {
  return role !== null && (PERMS[perm] as readonly SpaceRole[]).includes(role);
}

export type { Perm };

function can(a: Access, perm: Perm): boolean {
  return a.actor.siteManager || byRole(a.role, perm);
}

function need(a: Access, perm: Perm): void {
  if (!can(a, perm)) throw forbidden();
}

/** True when only being a site manager allows it (recorded in the audit trail). */
function viaSiteManager(a: Access, perm: Perm): boolean {
  return a.actor.siteManager && !byRole(a.role, perm);
}

/**
 * May this account create a Club: a super manager always; never an account a super manager said "🚫 No new Clubs" of
 * (2026-12-09, the signed-in night test); otherwise CLUB_CREATION "anyone", or the owner or a manager of a Club that
 * counts for ratings and that someone else created (2026-12-08, the owner: "admins can admin their clubs, they can also
 * create clubs" - space-store.ts adminOfAClub says which).
 */
async function mayCreateClub(c: Ctx, who: Who): Promise<boolean> {
  const d = c.get('deps');
  if (who.actor.siteManager) return true;
  if (await noNewClubs(d.db, who.user.id)) return false;
  return d.config.clubCreation === 'anyone' || (await adminOfAClub(d.db, who.user.id));
}

/** ⏳ A new Club's ratings (NEW_CLUB_RATINGS "approval"): waiting for a super manager's approval - a super manager's own count at once. */
function newClubRatingsMode(config: Config, who: Who): 'counted' | 'pending' {
  return config.newClubRatings === 'counted' || who.actor.siteManager ? 'counted' : 'pending';
}

function cannotCreateClub(): ApiError {
  return new ApiError(403, 'cannot_create_club', 'Only Club admins can create a Club. Ask to join a Club, or ask its owner to make you a manager.');
}

/**
 * ⏳ At most one Club waiting for approval per account (2026-12-09, the signed-in night test): a new Club that would wait
 * too, while one of theirs still does, is refused - 409 club_waiting. Super managers' Clubs count at once (exempt).
 * (createSpace checks it again in its insert: two at once can't both pass.)
 */
async function oneClubWaiting(c: Ctx, who: Who): Promise<void> {
  const d = c.get('deps');
  if (newClubRatingsMode(d.config, who) === 'pending' && (await ownsPendingClub(d.db, who.user.id))) throw clubWaiting();
}

function clubWaiting(): ApiError {
  return new ApiError(409, 'club_waiting', "One of your Clubs is still waiting for a super manager's approval. You can create another once it's approved.");
}

function raced(): ApiError {
  return new ApiError(409, 'conflict', 'Something changed in the meantime. Reload and try again.');
}

function limitReached(message: string): ApiError {
  return new ApiError(409, 'limit_reached', message);
}

function param(c: Ctx, name: string): string | undefined {
  return c.req.param(name) as string | undefined;
}

// ---- answers ---------------------------------------------------------------------------------

/**
 * A JSON answer whose document values are put in as the stored JSON text, without parsing them again
 * (they can be megabytes). The database only holds valid JSON there (json_valid check, and the API
 * stores what JSON.stringify made), so the answer is valid JSON.
 */
function rawJson(c: Ctx, status: 200 | 409, fields: Record<string, unknown>, docsField: string, docs: string[]): Response {
  const head = JSON.stringify(fields).slice(0, -1);
  const sep = head.length > 1 ? ',' : '';
  return c.body(`${head}${sep}${JSON.stringify(docsField)}:[${docs.join(',')}]}`, status, {
    'content-type': 'application/json; charset=UTF-8',
  });
}

function docJson(d: DocMeta, value: string | null | undefined, includeValue: boolean): string {
  const meta = JSON.stringify({ key: d.key, version: d.version, seq: d.seq, deleted: d.deleted, updatedAt: d.updatedAt });
  if (!includeValue) return meta;
  return `${meta.slice(0, -1)},"value":${d.deleted || value === null || value === undefined ? 'null' : value}}`;
}

/** The longest prefix of `docs` whose sizes fit `budget` (at least one). */
function withinBudget(docs: DocMeta[], budget: number): DocMeta[] {
  const out: DocMeta[] = [];
  let used = 0;
  for (const d of docs) {
    if (out.length > 0 && used + d.size > budget) break;
    out.push(d);
    used += d.size;
  }
  return out;
}

function memberJson(m: { user_id: string; email: string; name: string | null; role: SpaceRole; created_at: number; player_name: string | null }) {
  return { userId: m.user_id, email: m.email, name: m.name, role: m.role, playerName: m.player_name, joinedAt: m.created_at };
}

function inviteJson(i: InviteRow) {
  return {
    id: i.id,
    emailHint: i.email_hint,
    role: i.role,
    status: i.status,
    invitedBy: i.invited_by,
    createdAt: i.created_at,
    expiresAt: i.expires_at,
    playerName: i.player_name ?? null,
  };
}

/**
 * The account name of a confirmed, enabled account with this address - an email's "Hello Zoe," (2026-12-09). Only a
 * confirmed address: the name was typed by whoever owns the address, never by a third party (email.ts greeting).
 */
async function confirmedAccountName(db: SqlDatabase, email: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT name FROM users WHERE email = ?1 AND email_verified_at IS NOT NULL AND disabled_at IS NULL')
    .bind(email.toLowerCase())
    .first<{ name: string | null }>();
  return row?.name ?? null;
}

/** A space as GET /spaces lists it (my role, my roster name). */
function summaryJson(r: MySpaceRow) {
  return {
    id: r.id,
    name: r.name,
    serial: formatSerial(r.serial),
    role: r.role,
    playerName: r.player_name,
    memberCount: r.member_count,
    seq: r.seq,
    sizeBytes: r.size_bytes,
    docCount: r.doc_count,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    // (when I came in - 2026-12-09: the pages' one-time "🎉 You joined …" card)
    joinedAt: r.joined_at,
  };
}

/**
 * Email invitations become memberships by themselves (2026-12-07, the owner: a manager "should be able to add
 * directly players from the contact list to the session"): when someone whose CONFIRMED address was invited
 * signs in or lists their spaces, they're in - linked to the roster name the invitation names, if it's free.
 * Not for a space they left, or whose invitation they declined, before (those wait in GET /spaces/invites);
 * nor past the member limits. The inviter's answer was the same whatever the address, and stays so: nothing
 * here tells the inviter anything they wouldn't see anyway once the person is in. Never fails a sign-in.
 */
export async function joinInvitedSpaces(
  d: Pick<Deps, 'db' | 'now' | 'clientIp'>,
  user: Pick<UserRow, 'id' | 'email' | 'email_verified_at' | 'disabled_at'>,
): Promise<number> {
  if (user.email_verified_at === null || user.disabled_at !== null) return 0;
  let joined = 0;
  try {
    for (const invite of await invitesToJoin(d.db, user, d.now())) {
      if ((await memberRole(d.db, invite.space_id, user.id)) === null) {
        if ((await countMemberships(d.db, user.id)) >= MAX_MEMBERSHIPS_PER_USER) break;
        if ((await countMembers(d.db, invite.space_id)) >= MAX_MEMBERS_PER_SPACE) continue;
      }
      const at = d.now();
      const done = await acceptInvite(d.db, invite.id, user, at);
      if (!done.ok) continue;
      joined += 1;
      const base = { spaceId: invite.space_id, targetUserId: user.id, ip: d.clientIp };
      await recordSpaceEvent(d.db, { ...base, type: 'invite_accepted', actorUserId: user.id, detail: invite.role }, at);
      if (done.linked) await recordSpaceEvent(d.db, { ...base, type: 'player_linked', actorUserId: invite.invited_by }, at);
      // (B5.4: already the player of a name on this roster - the membership linked to it)
      else if (await linkMembershipToOwnPlayer(d.db, invite.space_id, user.id, at)) await recordSpaceEvent(d.db, { ...base, type: 'player_linked', actorUserId: user.id, detail: 'own' }, at);
    }
  } catch (err) {
    console.error('[accounts] joining invited sessions failed:', err instanceof Error ? err.message : 'unknown error');
  }
  return joined;
}

/** 🚩 A Club's flags in an answer: what to look at, what was looked at, and both's details (src/club-flags.ts). */
function flagJson(r: FlagReport | undefined): FlagReport {
  return r ?? { flags: [], reviewedFlags: [], flagDetails: {} };
}

/** ✅ / ⏳ / 🚫 who changed a Club's ratings last, and when ("Approved by Sam, Dec 9 3:25 AM"). */
function ratingsChangeJson(t: RatingsChange | undefined) {
  return { ratingsChangedBy: t?.by ?? null, ratingsChangedAt: t?.at ?? null, ratingsChangedTo: t?.to ?? null };
}

function eventJson(e: SpaceEventView): EventOut & Record<string, unknown> {
  return {
    id: e.id,
    at: e.created_at,
    spaceId: e.space_id,
    type: e.type,
    actor: e.actor_user_id ? { userId: e.actor_user_id, email: e.actor_email, name: e.actor_name } : null,
    viaSiteManager: e.via_site_manager === 1,
    target: e.target_user_id ? { userId: e.target_user_id, email: e.target_email, name: e.target_name } : null,
    targetPlayerId: e.target_player_id,
    detail: e.detail,
  };
}

// ---- paging and query strings ----------------------------------------------------------------

export function encodeCursor(values: Array<string | number>): string {
  return Buffer.from(JSON.stringify(values), 'utf8').toString('base64url');
}

/** A cursor this API gave out, checked against the shape it must have ('n' number, 's' string). */
export function decodeCursor(c: Ctx, shape: string): Array<string | number> | null {
  const raw = c.req.query('cursor');
  if (raw === undefined || raw === '') return null;
  const bad = () => invalidInput('cursor', 'This cursor is not valid. Start from the first page.');
  if (raw.length > 400 || !/^[A-Za-z0-9_-]+$/.test(raw)) throw bad();
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    throw bad();
  }
  if (!Array.isArray(value) || value.length !== shape.length) throw bad();
  value.forEach((v, i) => {
    const ok = shape[i] === 'n' ? Number.isSafeInteger(v) : typeof v === 'string' && v.length <= 300;
    if (!ok) throw bad();
  });
  return value as Array<string | number>;
}

export function queryInt(c: Ctx, name: string, fallback: number, min: number, max: number): number {
  const raw = c.req.query(name);
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d{1,16}$/.test(raw)) throw invalidInput(name, `${name} must be a whole number.`);
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < min || n > max) throw invalidInput(name, `${name} must be between ${min} and ${max}.`);
  return n;
}

export function querySearch(c: Ctx, name = 'q'): string {
  const raw = c.req.query(name) ?? '';
  const q = raw.trim();
  if (q.length > 64 || /[\u0000-\u001f\u007f]/.test(q)) throw invalidInput(name, 'Search for at most 64 plain characters.');
  return q;
}

// ---- 🎱 a game starter's documents ------------------------------------------------------------
// (2026-12-09, the signed-in night test: a game starter could overwrite the Club's shared stats, ratings and history
// documents.) A game starter writes only what their board saves while it runs a night - the scoreboard's state and the
// day each player was first added (space-store.ts STARTER_DOC_KEYS) - whole, in the shape the app saves, and no bigger
// than a real night's needs by far. Everything else is for the owner and managers; a game starter's device sends
// nothing else (js/cloud-sync.js STARTER_DOCS keeps the rest on the device).

/** The scoreboard's state from a game starter: a real night's is tens of kilobytes; the Club's room is 50 MiB. */
export const MAX_STARTER_STATE_BYTES = 1_000_000;
/** The days players were added (name -> ISO time): ~60 bytes a player. */
export const MAX_STARTER_ADDED_BYTES = 200_000;
const MAX_STARTER_PLAYERS = 5_000;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
const stringsOrNone = (v: unknown) => v === undefined || v === null || (Array.isArray(v) && v.every((x) => typeof x === 'string'));
const idsOrNone = (v: unknown) => v === undefined || v === null || (Array.isArray(v) && v.every((x) => typeof x === 'string' || typeof x === 'number'));
const countsOrNone = (v: unknown) => v === undefined || (isPlainObject(v) && Object.values(v).every((n) => typeof n === 'number' && Number.isFinite(n)));

/**
 * What's wrong with a scoreboard state (`poolMasterCounter.state.v2`, parsed), or null: the fields the app's saveState
 * always writes - its players (each an id and a name), the current game, the race's game history and wins - with the
 * types the app reads them as (js/app.js loadState, cloudValidState).
 */
export function boardStateProblem(v: unknown): string | null {
  if (!isPlainObject(v)) return 'The board is a JSON object.';
  const players = v.players;
  if (!Array.isArray(players) || players.length > MAX_STARTER_PLAYERS) return `players is a list of at most ${MAX_STARTER_PLAYERS} players.`;
  for (const p of players) {
    if (!isPlainObject(p) || typeof p.name !== 'string' || p.name.length > 200 || (typeof p.id !== 'string' && typeof p.id !== 'number')) {
      return 'Each player has an id and a name (at most 200 characters).';
    }
  }
  if (!isPlainObject(v.currentGame)) return 'currentGame is an object.';
  if (!Array.isArray(v.gameHistory)) return 'gameHistory is a list.';
  for (const e of v.gameHistory) {
    if (typeof e === 'string') continue;
    if (!isPlainObject(e) || (e.ts !== undefined && typeof e.ts !== 'string') || !stringsOrNone(e.winnerNames) || !stringsOrNone(e.opponentNames) || !idsOrNone(e.winnerIds) || !stringsOrNone(e.tags)) {
      return "Each game in gameHistory is one the app saves (ts, winnerNames, opponentNames, winnerIds, tags).";
    }
    if (e.raceTeams !== undefined && e.raceTeams !== null && !Array.isArray(e.raceTeams)) return "A game's raceTeams is a list.";
  }
  if (!isPlainObject(v.playerWins) || !countsOrNone(v.playerWins)) return 'playerWins counts each player\'s wins.';
  for (const f of ['teamWins', 'teamMvpWins']) if (!countsOrNone(v[f])) return `${f} counts wins.`;
  if (v.queue !== undefined && !Array.isArray(v.queue)) return 'queue is a list.';
  if (v.rotation !== undefined && !isPlainObject(v.rotation)) return 'rotation is an object.';
  if (v.gamesPlayedCount !== undefined && (typeof v.gamesPlayedCount !== 'number' || !Number.isFinite(v.gamesPlayedCount))) return 'gamesPlayedCount is a number.';
  return null;
}

/** What's wrong with the days players were added (`poolMasterCounter.playerAdded.v1`, parsed): name -> ISO time. */
export function playerAddedProblem(v: unknown): string | null {
  if (!isPlainObject(v)) return 'The days players were added are a JSON object.';
  for (const [name, at] of Object.entries(v)) {
    if (name.length > 200 || typeof at !== 'string' || at.length > 40) return 'Each player name (at most 200 characters) has the time it was added (an ISO date).';
  }
  return null;
}

/**
 * A game starter's batch: their two documents only - whole, as the text the app saved (a JSON string holding the
 * object), the shape checked, under its size cap - and the parts of an older big value of them, to delete. Throws the
 * refusal: 403 for any other document or for deleting the board, 413 past the cap, 400 for a shape the app doesn't save.
 */
function starterOps(ops: DocOp[]): void {
  const notTheirs = () =>
    forbidden("A game starter's board writes only the scoreboard and the days players were added: the Club's stats, ratings and history are for its owner and managers.");
  ops.forEach((op, i) => {
    if (op.text === null) {
      if (isStarterDocPart(op.key)) return;
      throw isStarterDocKey(op.key) ? forbidden("A game starter can't delete the Club's board.") : notTheirs();
    }
    if (!isStarterDocKey(op.key)) throw notTheirs();
    const at = `ops[${i}].value`;
    const state = isBoardDocKey(op.key); // (the scoreboard's, or a 🎱 table's - Table 2's on: src/space-store.ts)
    const cap = state ? MAX_STARTER_STATE_BYTES : MAX_STARTER_ADDED_BYTES;
    if (op.bytes > cap) throw new ApiError(413, 'payload_too_large', `This document can be at most ${cap} bytes from a game starter.`, { field: at });
    let value: unknown;
    try {
      const stored: unknown = JSON.parse(op.text);
      value = typeof stored === 'string' ? JSON.parse(stored) : undefined;
    } catch {
      value = undefined;
    }
    if (value === undefined) throw invalidInput(at, 'Send the document as the text the app saves (a JSON string holding an object).');
    const problem = state ? boardStateProblem(value) : playerAddedProblem(value);
    if (problem) throw invalidInput(at, problem);
  });
}

// ---- the routes ------------------------------------------------------------------------------

// (the Hono app's exact type - its base path - doesn't matter here)
export function registerSpaceRoutes(app: Hono<AppEnv, any, any>, h: RouteHelpers): void {
  const db = (c: Ctx) => h.deps(c).db;
  const now = (c: Ctx) => h.deps(c).now();

  async function signedIn(c: Ctx): Promise<Who> {
    const session = await h.requireSession(c);
    const d = h.deps(c);
    return { user: session.user, actor: { userId: session.user.id, siteManager: await isSuperManager(d.db, d.config, session.user, d.now()) } };
  }

  /** The space in the path (or `opts.spaceId`), as this user may see it - or 404. */
  async function access(c: Ctx, who: Who, opts: { allowDeleted?: boolean; spaceId?: string } = {}): Promise<Access> {
    const id = opts.spaceId ?? param(c, 'spaceId');
    if (!isSpaceId(id)) throw notFound();
    const found = await findSpaceWithRole(db(c), id, who.user.id);
    if (!found) throw notFound();
    if (found.space.deleted_at !== null && !(opts.allowDeleted && who.actor.siteManager)) throw notFound();
    if (found.role === null && !who.actor.siteManager) throw notFound();
    return { ...who, space: found.space, role: found.role };
  }

  async function audit(c: Ctx, event: Omit<SpaceEvent, 'ip'>): Promise<void> {
    const d = h.deps(c);
    try {
      await recordSpaceEvent(d.db, { ...event, ip: d.clientIp }, d.now());
    } catch (err) {
      console.error('[accounts] space audit write failed:', err instanceof Error ? err.message : 'unknown error');
    }
  }

  /**
   * B5.4 (the owner, 2026-12-09: "when an account is already linked to a player who is on another of its Clubs' rosters,
   * link that membership automatically"): someone just in a Club (code, invitation, request) whose own player is on its
   * roster gets their membership linked to that name - if they have none there and nobody else has it.
   */
  async function linkOwnPlayer(c: Ctx, spaceId: string, userId: string): Promise<void> {
    if (await linkMembershipToOwnPlayer(db(c), spaceId, userId, now(c))) {
      await audit(c, { type: 'player_linked', spaceId, actorUserId: userId, targetUserId: userId, detail: 'own' });
    }
  }

  async function input(c: Ctx, allowed: readonly string[]): Promise<JsonObject> {
    const body = await h.body(c);
    allowOnly(body, allowed);
    return body;
  }

  /**
   * A document write's body (up to 8 MiB): its shape is checked before it is parsed - values nested
   * deeper than the database's JSON limit, or more objects and arrays than a Worker's memory should
   * hold, are refused without building them (see jsonShapeProblem).
   */
  async function writeInput(c: Ctx): Promise<JsonObject> {
    const text = await c.req.text();
    // the body itself and each op are two levels around a value, plus "ops"
    const problem = jsonShapeProblem(text, MAX_VALUE_DEPTH + 3, MAX_WRITE_CONTAINERS);
    if (problem === 'too_deep') throw invalidInput('ops', `A value can be nested at most ${MAX_VALUE_DEPTH} levels deep.`);
    if (problem === 'too_many') {
      throw invalidInput('ops', `At most ${MAX_WRITE_CONTAINERS} objects and arrays in one write: send fewer documents at a time.`);
    }
    const body = parseJsonObject(text);
    allowOnly(body, ['ops']);
    return body;
  }

  const readLimits = (c: Ctx, who: Who) => h.limit(c, ['spaceReadIp', h.ipSubject(c)], ['spaceReadUser', who.user.id]);
  const manageLimits = (c: Ctx, who: Who) => h.limit(c, ['spaceManageUser', who.user.id]);
  /** The per-/48 check that goes before a per-IP one (none for IPv4). */
  const netCheck = (c: Ctx, bucket: RateLimitBucket): Array<[RateLimitBucket, string]> => {
    const net = h.netSubject(c);
    return net ? [[bucket, net]] : [];
  };

  async function spaceView(c: Ctx, a: Access) {
    const s = a.space;
    const handover = await handoverOf(db(c), s.id, now(c));
    const view: Record<string, unknown> = {
      id: s.id,
      name: s.name,
      serial: formatSerial(s.serial),
      role: a.role,
      siteManager: a.actor.siteManager,
      superManager: a.actor.siteManager,
      createdAt: s.created_at,
      updatedAt: s.updated_at,
      seq: s.seq,
      sizeBytes: s.size_bytes,
      docCount: s.doc_count,
      quotaBytes: h.deps(c).config.spaceQuotaBytes,
      memberCount: await countMembers(db(c), s.id),
      gameCount: s.game_count,
      // (what its games take, against quotaBytes - a Club's games have that much room besides its documents)
      gamesBytes: s.games_bytes,
      // (⏳ waiting for a super manager's approval / ✅ counted / 🚫 left out of ratings - 2026-12-09)
      ratingsMode: s.ratings_mode,
      me: {
        userId: a.user.id,
        role: a.role,
        playerName: a.role ? await playerNameOf(db(c), s.id, a.user.id) : null,
        // (a hand-over offered to me: accept or decline it - POST /spaces/:id/transfer/accept | decline)
        handoverOffered: handover !== null && handover.to_user_id === a.user.id,
        // (my own requests waiting here - "Your request is waiting - Take back…" after a reload too; and whether I'm on
        // its player list - "ask a manager" when I'm not: 2026-12-09, the signed-in night test)
        ...(a.role
          ? {
              requests: (await myPendingRequestsIn(db(c), s.id, a.user.id)).map((r) => ({ id: r.id, kind: r.kind, createdAt: r.created_at })),
              onRoster: await memberOnRoster(db(c), s.id, a.user.id),
            }
          : {}),
      },
    };
    if (s.deleted_at !== null) {
      view.deletedAt = s.deleted_at;
      view.purgeAt = s.deleted_at + PURGE_AFTER_MS;
    }
    // Players see the space; the owner, managers and site managers also see who is in it.
    if (can(a, 'members')) {
      view.handover = handover ? { toUserId: handover.to_user_id, offeredBy: handover.offered_by, createdAt: handover.created_at, expiresAt: handover.expires_at } : null;
      view.inviteCode = formatInviteCode(s.invite_code);
      // (games each member recorded here - finding A7: who sent what is part of hunting it down)
      const recorded = await gamesRecordedBy(db(c), s.id);
      view.members = (await spaceMembers(db(c), s.id)).map((m) => ({ ...memberJson(m), gamesRecorded: recorded.get(m.user_id) ?? 0 }));
      view.requests = (await pendingRequests(db(c), s.id)).map((r) => ({
        id: r.id,
        kind: r.kind,
        status: r.status,
        createdAt: r.created_at,
        user: { id: r.user_id, email: r.email, name: r.name },
        canDecide: r.user_id !== a.user.id && can(a, r.kind === 'manager' ? 'managers' : 'members'),
      }));
      view.invites = (await pendingInvites(db(c), s.id, now(c))).map(inviteJson);
      // (🚪 new members by code need approval; 🔔 who came in by the code, or asked, in the last 7 days that I haven't
      // marked seen - 2026-12-09)
      view.joinApproval = s.join_approval === 1;
      view.joinNotices = (await joinNotices(db(c), s.id, a.user.id, now(c))).map((r) => ({
        userId: r.user_id,
        email: r.email,
        name: r.name,
        how: r.type === 'member_joined' ? 'joined' : 'asked',
        at: r.created_at,
      }));
    }
    return view;
  }

  /** Reads the space again (after a change) and answers its view. */
  async function freshView(c: Ctx, who: Who, spaceId?: string) {
    return spaceView(c, await access(c, who, spaceId ? { spaceId } : {}));
  }

  // Every state-changing request here is JSON, said so in its Content-Type (as well as the Origin check
  // every POST already has): a form or a "simple" cross-site request can't produce it.
  app.use('*', async (c, next) => {
    const path = c.req.path;
    const ours = /\/api\/account\/(spaces|admin|players|imports)(\/|$)/.test(path);
    const method = c.req.method;
    if (ours && method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      const type = c.req.header('content-type') ?? '';
      if (!/^application\/json\s*(;|$)/i.test(type)) {
        throw new ApiError(415, 'unsupported_media_type', 'Send the request as JSON (Content-Type: application/json).');
      }
    }
    await next();
  });

  // ---- my spaces, requests and invitations (static paths before /spaces/:spaceId) ---------------

  // POST /spaces { name } - a new, empty space; its creator is the owner. ⏳ One that waits for approval: every super
  // manager hears of it (notifyClubWaiting), and its owner can't make another until it's approved (409 club_waiting).
  app.post('/spaces', async (c) => {
    const who = await signedIn(c);
    if (!(await mayCreateClub(c, who))) throw cannotCreateClub();
    await oneClubWaiting(c, who);
    await h.limit(c, ['spaceCreateIp', h.ipSubject(c)], ['spaceCreateUser', who.user.id]);
    const body = await input(c, ['name']);
    const name = readSpaceName(body);
    const d = h.deps(c);
    if ((await countMemberships(d.db, who.user.id)) >= MAX_MEMBERSHIPS_PER_USER) {
      throw limitReached(`You are in ${MAX_MEMBERSHIPS_PER_USER} Clubs already. Leave one first.`);
    }
    const ratingsMode = newClubRatingsMode(d.config, who);
    const id = await createSpace(d.db, { name, userId: who.user.id, now: d.now(), maxOwned: d.config.maxSpacesPerUser, ratingsMode });
    if (!id) {
      await oneClubWaiting(c, who); // (another one made a moment ago, waiting too)
      throw limitReached(
        `You can own at most ${d.config.maxSpacesPerUser} Clubs (deleted ones count until they are purged, 30 days after). Delete or hand one over first.`,
      );
    }
    await audit(c, { type: 'space_created', spaceId: id, actorUserId: who.user.id });
    if (ratingsMode === 'pending') notifyClubWaiting(c, id);
    return c.json({ space: await freshView(c, who, id) }, 201);
  });

  /**
   * ⏳ Emails every super manager whose rights are on that a new Club waits for their approval (2026-12-09, the signed-in
   * night test: "nobody alerted the super admin") - once, when it's made; its number and the way to 🌐 All Clubs, no
   * name (email.ts clubWaitingEmail). After the answer; at most 30 a day per super manager, the rest wait on /manage.
   */
  function notifyClubWaiting(c: Ctx, spaceId: string): void {
    const d = h.deps(c);
    h.afterAnswer(c, 'Club waiting notice', async () => {
      const rules = d.rateLimits ?? RATE_LIMITS;
      const row = await d.db.prepare('SELECT serial, ratings_mode FROM spaces WHERE id = ?1 AND deleted_at IS NULL').bind(spaceId).first<{ serial: number | null; ratings_mode: string }>();
      if (!row || row.ratings_mode !== 'pending') return;
      for (const to of await activeSuperManagerEmails(d.db, d.config)) {
        if (!(await hitRateLimit(d.db, 'clubWaitingNoticeAdmin', to, d.now(), rules)).allowed) continue;
        await d.email.send(clubWaitingEmail(to, `${d.config.appOrigin}/manage#allCard`, formatSerial(row.serial)));
      }
    });
  }

  /**
   * 🎱 Emails the Club's owner that a manager named a game starter (2026-12-09, the signed-in night test: "a manager could
   * invite sock-puppet game starters") - each time a manager does it (an invitation as one, a player made one, someone let
   * in as one); the owner or a super manager naming one sends nothing. The Club's number and the role only, and the way
   * to /manage (email.ts starterNamedEmail). After the answer; at most 20 a day per Club.
   */
  function notifyStarterNamed(c: Ctx, a: Access): void {
    if (a.role !== 'manager' || a.actor.siteManager) return;
    const d = h.deps(c);
    const spaceId = a.space.id;
    const serial = formatSerial(a.space.serial);
    h.afterAnswer(c, 'game starter notice', async () => {
      if (!(await hitRateLimit(d.db, 'starterNoticeSpace', spaceId, d.now(), d.rateLimits ?? RATE_LIMITS)).allowed) return;
      const owner = await d.db
        .prepare(
          `SELECT u.email FROM space_members m JOIN users u ON u.id = m.user_id
           WHERE m.space_id = ?1 AND m.role = 'owner' AND u.disabled_at IS NULL AND u.email_verified_at IS NOT NULL`,
        )
        .bind(spaceId)
        .first<{ email: string }>();
      if (owner) await d.email.send(starterNamedEmail(owner.email.toLowerCase(), `${d.config.appOrigin}/manage`, serial));
    });
  }

  // GET /spaces - the spaces I'm in, with my role (email invitations to my address joined first).
  app.get('/spaces', async (c) => {
    const who = await signedIn(c);
    await readLimits(c, who);
    await joinInvitedSpaces(h.deps(c), who.user);
    const rows = await listMySpaces(db(c), who.user.id);
    // (🔔 a Club I own or manage: how many came in by its code, or asked, that I haven't marked seen - its 🆕 on /manage)
    const fresh = await joinNoticeCounts(db(c), who.user.id, now(c));
    return c.json({
      siteManager: who.actor.siteManager,
      superManager: who.actor.siteManager,
      canCreateClub: await mayCreateClub(c, who),
      spaces: rows.map((r) => (r.role === 'owner' || r.role === 'manager' ? { ...summaryJson(r), newJoins: fresh.get(r.id) ?? 0 } : summaryJson(r))),
    });
  });

  // GET /spaces/handovers - the hand-overs offered to me that wait for my answer (Clubs I'm a member of).
  app.get('/spaces/handovers', async (c) => {
    const who = await signedIn(c);
    await readLimits(c, who);
    const rows = await handoversFor(db(c), who.user.id, now(c));
    return c.json({
      handovers: rows.map((r) => ({
        spaceId: r.space_id,
        spaceName: r.space_name,
        serial: formatSerial(r.serial),
        fromUserId: r.from_user_id,
        createdAt: r.created_at,
        expiresAt: r.expires_at,
      })),
    });
  });

  // POST /spaces/join { inviteCode, as?: 'player' | 'manager' } - joins with the code, as a player, at once
  // (2026-12-07, the owner: "with an invite code, someone should be able to join right away"): 200 { space, role }
  // - the same answer for someone already in it. `as: 'manager'`: in as a player too (anyone with the code is),
  // and a manager request for the owner or a site manager to answer: 202 { request, space, role }.
  // 🚪 A Club whose new members by code need approval (2026-12-09, the signed-in night test: a posted invite code let
  // anyone in): someone not in it yet asks instead - a join request its owner and managers approve or deny as any
  // other, whatever `as` says: 202 { waiting: true, request } (no space: they aren't in it).
  app.post('/spaces/join', async (c) => {
    const who = await signedIn(c);
    // Counted before the code is looked up: every code tried counts.
    await h.limit(c, ...netCheck(c, 'spaceRequestNet'), ['spaceRequestIp', h.ipSubject(c)], ['spaceRequestUser', who.user.id]);
    const body = await input(c, ['inviteCode', 'as']);
    const as = readChoice(body, 'as', ['player', 'manager'] as const, 'player');
    const code = normaliseInviteCode(body.inviteCode);
    const space = code ? await findSpaceByInviteCode(db(c), code) : null;
    const noSuchCode = () => new ApiError(404, 'not_found', 'No Club has this invite code. Check it, or ask for a new one.', { field: 'inviteCode' });
    if (!space || !code) throw noSuchCode();
    let role = await memberRole(db(c), space.id, who.user.id);
    if (as === 'manager' && (role === 'manager' || role === 'owner')) {
      throw new ApiError(409, 'already_member', 'You already manage this Club.');
    }
    if (as === 'manager' && (await countPendingRequests(db(c), space.id)) >= MAX_PENDING_REQUESTS_PER_SPACE) {
      throw limitReached('This Club has too many requests waiting. Try again later.');
    }
    if (role === null) {
      if ((await countMemberships(db(c), who.user.id)) >= MAX_MEMBERSHIPS_PER_USER) {
        throw limitReached(`You are in ${MAX_MEMBERSHIPS_PER_USER} Clubs already. Leave one first.`);
      }
      if ((await countMembers(db(c), space.id)) >= MAX_MEMBERS_PER_SPACE) throw limitReached('This Club is full.');
      // (🚪 approval needed: a join request - not for someone removed since the code was made, who gets the wrong code's 404)
      const askToJoin = async () => {
        if (await wasRemovedSinceCode(db(c), space.id, who.user.id)) throw noSuchCode();
        return makeRequest(c, who, space, 'join', { waiting: true });
      };
      if (space.join_approval === 1) return askToJoin();
      const joined = await joinWithCode(db(c), { spaceId: space.id, code, userId: who.user.id, now: now(c) });
      role = await memberRole(db(c), space.id, who.user.id);
      // (not in after all: the code was replaced, or the space deleted or filled, a moment ago - or approval switched on)
      if (role === null) {
        if ((await countMembers(db(c), space.id)) >= MAX_MEMBERS_PER_SPACE) throw limitReached('This Club is full.');
        const again = await findSpaceByInviteCode(db(c), code);
        if (again && again.id === space.id && again.join_approval === 1) return askToJoin();
        throw noSuchCode();
      }
      if (joined) {
        await audit(c, { type: 'member_joined', spaceId: space.id, actorUserId: who.user.id, targetUserId: who.user.id, detail: 'code' });
        await linkOwnPlayer(c, space.id, who.user.id);
      }
    }
    const mine = await mySpace(db(c), who.user.id, space.id);
    if (!mine) throw noSuchCode();
    const extra = { space: summaryJson(mine), role: mine.role };
    if (as === 'manager') return makeRequest(c, who, space, 'manager', extra);
    return c.json(extra, 200);
  });

  async function makeRequest(
    c: Ctx,
    who: Who,
    space: { id: string; name: string },
    kind: RequestKind,
    extra: Record<string, unknown> = {},
  ): Promise<Response> {
    if ((await countPendingRequests(db(c), space.id)) >= MAX_PENDING_REQUESTS_PER_SPACE) {
      throw limitReached('This Club has too many requests waiting. Try again later.');
    }
    const { request, created } = await createRequest(db(c), { spaceId: space.id, userId: who.user.id, kind, now: now(c) });
    if (created) {
      await audit(c, { type: 'request_created', spaceId: space.id, actorUserId: who.user.id, targetUserId: who.user.id, detail: kind });
      if (kind === 'manager' || kind === 'starter') notifyManagerRequest(c, space.id, who.user.id, kind);
    }
    return c.json(
      { ...extra, request: { id: request.id, kind: request.kind, status: request.status, spaceName: space.name, createdAt: request.created_at } },
      202,
    );
  }

  /**
   * Emails the space's owner and the site managers that a manager request is waiting - no token, no
   * name (see email.ts), after the answer. At most 5 a day per person asking, 10 per space and 30 per
   * site manager; past that the request is still made, just without an email.
   * 🎱 A game-starter request (2026-12-09): the owner only - its managers answer it too, on /manage; a super manager
   * isn't needed for it. Each email says the Club's number and the role asked for, and greets its recipient by their
   * own account name (email.ts greeting - the anti-phishing rule: nothing a third party typed).
   */
  function notifyManagerRequest(c: Ctx, spaceId: string, requesterId: string, kind: 'manager' | 'starter' = 'manager'): void {
    const d = h.deps(c);
    h.afterAnswer(c, 'manager request notice', async () => {
      const rules = d.rateLimits ?? RATE_LIMITS;
      if (!(await hitRateLimit(d.db, 'managerNoticeUser', requesterId, d.now(), rules)).allowed) return;
      if (!(await hitRateLimit(d.db, 'managerNoticeSpace', spaceId, d.now(), rules)).allowed) return;
      const owner = await d.db
        .prepare(
          `SELECT u.id, u.email, u.name, u.email_verified_at, s.serial FROM space_members m JOIN users u ON u.id = m.user_id
           JOIN spaces s ON s.id = m.space_id
           WHERE m.space_id = ?1 AND m.role = 'owner' AND u.disabled_at IS NULL`,
        )
        .bind(spaceId)
        .first<{ id: string; email: string; name: string | null; email_verified_at: number | null; serial: number | null }>();
      const serial = formatSerial(
        owner ? owner.serial : ((await d.db.prepare('SELECT serial FROM spaces WHERE id = ?1').bind(spaceId).first<{ serial: number | null }>())?.serial ?? null),
      );
      const recipients = new Map<string, boolean>(); // address -> as a site manager
      if (kind === 'manager') for (const admin of await activeSuperManagerEmails(d.db, d.config)) recipients.set(admin, true);
      if (owner && owner.email_verified_at !== null && owner.id !== requesterId && !recipients.has(owner.email)) {
        recipients.set(owner.email.toLowerCase(), false);
      }
      for (const [to, asSiteManager] of recipients) {
        // (a site manager hears about every space: at most 30 a day, the rest wait on /admin)
        if (asSiteManager && !(await hitRateLimit(d.db, 'managerNoticeAdmin', to, d.now(), rules)).allowed) continue;
        const ownName = await confirmedAccountName(d.db, to);
        await d.email.send(managerRequestEmail(to, `${d.config.appOrigin}${asSiteManager ? '/admin' : '/manage'}`, asSiteManager, { serial, kind, ownName }));
      }
    });
  }

  // GET /spaces/requests - my own requests (newest first).
  app.get('/spaces/requests', async (c) => {
    const who = await signedIn(c);
    await readLimits(c, who);
    const rows = await listMyRequests(db(c), who.user.id);
    return c.json({
      requests: rows.map((r) => ({ id: r.id, kind: r.kind, status: r.status, spaceName: r.space_name, createdAt: r.created_at, decidedAt: r.decided_at })),
    });
  });

  // POST /spaces/requests/:requestId/cancel - takes my pending request back.
  app.post('/spaces/requests/:requestId/cancel', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    await input(c, []);
    const id = param(c, 'requestId');
    const row = isId(id) ? await cancelRequest(db(c), id, who.user.id, now(c)) : null;
    if (!row) throw notFound('pending request');
    await audit(c, { type: 'request_cancelled', spaceId: row.space_id, actorUserId: who.user.id, targetUserId: who.user.id, detail: row.kind });
    return c.json({ request: { id: row.id, kind: row.kind, status: row.status } });
  });

  // GET /spaces/invites - invitations sent to my (confirmed) address that wait for me: the rest became
  // memberships by themselves (joinInvitedSpaces - first, here too); these are for a space I left or whose
  // invitation I declined before, or one past a limit.
  app.get('/spaces/invites', async (c) => {
    const who = await signedIn(c);
    await readLimits(c, who);
    await joinInvitedSpaces(h.deps(c), who.user);
    const rows = await listInvitesForEmail(db(c), who.user.email, now(c));
    return c.json({
      invites: rows.map((i) => ({ id: i.id, role: i.role, spaceName: i.space_name, createdAt: i.created_at, expiresAt: i.expires_at })),
    });
  });

  // POST /spaces/invites/:inviteId/accept - joins the space the invitation is for.
  app.post('/spaces/invites/:inviteId/accept', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    await input(c, []);
    const id = param(c, 'inviteId');
    const invite = isId(id) ? await findInviteForEmail(db(c), id, who.user.email, now(c)) : null;
    if (!invite) throw notFound('invitation');
    const role = await memberRole(db(c), invite.space_id, who.user.id);
    if (role === null) {
      if ((await countMemberships(db(c), who.user.id)) >= MAX_MEMBERSHIPS_PER_USER) {
        throw limitReached(`You are in ${MAX_MEMBERSHIPS_PER_USER} Clubs already. Leave one first.`);
      }
      if ((await countMembers(db(c), invite.space_id)) >= MAX_MEMBERS_PER_SPACE) throw limitReached('This Club is full.');
    }
    const done = await acceptInvite(db(c), invite.id, who.user, now(c));
    if (!done.ok) throw notFound('invitation');
    await audit(c, { type: 'invite_accepted', spaceId: invite.space_id, actorUserId: who.user.id, targetUserId: who.user.id, detail: invite.role });
    if (done.linked) await audit(c, { type: 'player_linked', spaceId: invite.space_id, actorUserId: invite.invited_by, targetUserId: who.user.id });
    else await linkOwnPlayer(c, invite.space_id, who.user.id);
    return c.json({ ok: true, spaceId: invite.space_id, role: (await memberRole(db(c), invite.space_id, who.user.id)) ?? invite.role });
  });

  // POST /spaces/invites/:inviteId/decline
  app.post('/spaces/invites/:inviteId/decline', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    await input(c, []);
    const id = param(c, 'inviteId');
    const invite = isId(id) ? await findInviteForEmail(db(c), id, who.user.email, now(c)) : null;
    if (!invite || !(await declineInvite(db(c), invite.id, who.user, now(c)))) throw notFound('invitation');
    await audit(c, { type: 'invite_declined', spaceId: invite.space_id, actorUserId: who.user.id, targetUserId: who.user.id, detail: invite.role });
    return c.json({ ok: true });
  });

  // ---- invitation requests: "add me to one of your sessions" ----------------------------------
  // (2026-12-07, the owner: "a button to request an invitation from the manager, with an input for his email,
  // and the name of the new player. the email should have a direct link for the manager to click, that would
  // add this player to the session. the same email should not be sendable more than 3 times so we avoid DOS
  // and spam attack")

  const INVITE_REQUEST_SENT = "If that email belongs to a Club manager, they'll get your request.";
  const DAY_SECONDS = 24 * 60 * 60;

  // POST /spaces/invite-requests { managerEmail, playerName } - always 202 with the same words: whether the
  // address is a session manager's, an account's that isn't, or nobody's. Everything before the answer is the
  // same work for all three (the limits, a stored row); the account is looked up, and the email sent, after it.
  app.post('/spaces/invite-requests', async (c) => {
    const who = await signedIn(c);
    const body = await input(c, ['managerEmail', 'playerName']);
    const managerEmail = readEmail(body, 'managerEmail');
    const playerName = readPlayerName(body);
    const d = h.deps(c);
    const hash = inviteRequestEmailHash(managerEmail);
    // Broadest first; a limit that refuses stops it, and the ones after don't count it (a person at their 3
    // for this address doesn't use up the address's day for everyone else).
    await h.limit(c, ...netCheck(c, 'inviteRequestNet'), ['inviteRequestIp', h.ipSubject(c)], ['inviteRequestUser', who.user.id]);
    const pairFull = () =>
      new ApiError(429, 'rate_limited', `You can send at most ${MAX_INVITE_REQUESTS_PER_PAIR} requests to one email address.`, { retryAfter: DAY_SECONDS });
    if ((await inviteRequestAttempts(d.db, who.user.id, hash)) >= MAX_INVITE_REQUESTS_PER_PAIR) throw pairFull();
    await h.limit(c, ['inviteRequestAddress', managerEmail]);
    if (!(await countInviteRequestAttempt(d.db, who.user.id, hash, d.now()))) throw pairFull();
    const token = newToken();
    const id = await createInviteRequest(d.db, { requesterId: who.user.id, managerEmail, playerName, tokenHash: sha256Hex(token), now: d.now() });
    await audit(c, { type: 'invite_request_created', spaceId: null, actorUserId: who.user.id });
    h.afterAnswer(c, 'invitation request email', async () => {
      const manager = await findSessionManagerByEmail(d.db, managerEmail);
      if (!manager || manager.id === who.user.id) return; // (nobody asks themselves)
      if (!(await addressInviteRequest(d.db, id, manager.id))) return;
      // (the token only in this email's link: /manage takes it out of the address bar at once; who asks is shown
      // there, never in the email - security review 2026-12-07, finding 4)
      await d.email.send(inviteRequestEmail(manager.email, `${d.config.appOrigin}/manage?request=${token}`));
    });
    return c.json({ ok: true, message: INVITE_REQUEST_SENT }, 202);
  });

  // GET /spaces/invite-requests - the requests I sent (newest first): the address only as a hint, never whose it is.
  app.get('/spaces/invite-requests', async (c) => {
    const who = await signedIn(c);
    await readLimits(c, who);
    const at = now(c);
    const rows = await listMyInviteRequests(db(c), who.user.id);
    return c.json({
      inviteRequests: rows.map((r) => ({
        id: r.id,
        emailHint: r.email_hint,
        playerName: r.player_name,
        status: r.status === 'pending' && r.expires_at <= at ? 'expired' : r.status,
        createdAt: r.created_at,
        expiresAt: r.expires_at,
        decidedAt: r.decided_at,
        spaceName: r.status === 'accepted' ? r.space_name : null,
      })),
    });
  });

  // POST /spaces/invite-requests/:id/cancel - takes my pending request back (its link stops working).
  app.post('/spaces/invite-requests/:requestId/cancel', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    await input(c, []);
    const id = param(c, 'requestId');
    const row = isId(id) ? await cancelInviteRequest(db(c), id, who.user.id, now(c)) : null;
    if (!row) throw notFound('pending request');
    await audit(c, { type: 'invite_request_cancelled', spaceId: null, actorUserId: who.user.id });
    return c.json({ inviteRequest: { id: row.id, status: row.status } });
  });

  /** The request behind an emailed link's token, for the manager it was sent to - or the one 404 for anything else. */
  async function requestForManager(c: Ctx, who: Who, token: unknown) {
    const found = isWellFormedToken(token) ? await findInviteRequestForManager(db(c), sha256Hex(token), who.user.id, now(c)) : null;
    if (!found) throw notFound('request');
    return { row: found, tokenHash: sha256Hex(token as string) };
  }

  // POST /spaces/invite-requests/view { token } - what the emailed link shows on /manage (a POST so the token
  // stays out of every address and log; it changes nothing): who asks, the name they asked for, and the
  // spaces I own or manage to add them to. Only the manager it was sent to, signed in: 404 for everyone else.
  app.post('/spaces/invite-requests/view', async (c) => {
    const who = await signedIn(c);
    await readLimits(c, who);
    const body = await input(c, ['token']);
    const { row } = await requestForManager(c, who, body.token);
    const spaces = await managedSpaces(db(c), who.user.id, row.requester_user_id);
    return c.json({
      request: { id: row.id, requesterEmail: row.requester_email, playerName: row.player_name, createdAt: row.created_at, expiresAt: row.expires_at },
      spaces: spaces.map((s) => ({ id: s.id, name: s.name, role: s.role, requesterIsMember: s.has_member === 1 })),
    });
  });

  // POST /spaces/invite-requests/accept { token, spaceId } - adds the requester to that space (mine to manage),
  // as a player, linked to the name they asked for when nobody else there has it. One click; once.
  app.post('/spaces/invite-requests/accept', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    const body = await input(c, ['token', 'spaceId']);
    const { row, tokenHash } = await requestForManager(c, who, body.token);
    if (!isSpaceId(body.spaceId)) throw invalidInput('spaceId', 'Choose one of your Clubs.');
    // (my role there decides - not being a site manager: the request was for the sessions I run)
    const a = await access(c, { ...who, actor: { ...who.actor, siteManager: false } }, { spaceId: body.spaceId });
    if (!byRole(a.role, 'members')) throw forbidden();
    if ((await memberRole(db(c), a.space.id, row.requester_user_id)) === null) {
      if ((await countMembers(db(c), a.space.id)) >= MAX_MEMBERS_PER_SPACE) throw limitReached('This Club is full.');
      if ((await countMemberships(db(c), row.requester_user_id)) >= MAX_MEMBERSHIPS_PER_USER) {
        throw limitReached('That person is in too many Clubs already.');
      }
    }
    const done = await acceptInviteRequest(db(c), { tokenHash, managerId: who.user.id, spaceId: a.space.id, now: now(c) });
    if (!done.ok) {
      // (answered a moment ago, or my role there went meanwhile: as it now stands)
      await requestForManager(c, who, body.token);
      need(await access(c, { ...who, actor: { ...who.actor, siteManager: false } }, { spaceId: a.space.id }), 'members');
      throw raced();
    }
    await audit(c, {
      type: 'invite_request_accepted',
      spaceId: a.space.id,
      actorUserId: who.user.id,
      targetUserId: row.requester_user_id,
      detail: done.linked ? 'linked' : 'not_linked',
    });
    if (!done.linked) await linkOwnPlayer(c, a.space.id, row.requester_user_id);
    return c.json({
      ok: true,
      spaceId: a.space.id,
      member: {
        userId: row.requester_user_id,
        role: (await memberRole(db(c), a.space.id, row.requester_user_id)) ?? 'player',
        playerName: await playerNameOf(db(c), a.space.id, row.requester_user_id),
      },
      linked: done.linked,
    });
  });

  // POST /spaces/invite-requests/decline { token } - the manager it was sent to says no (its link stops working).
  app.post('/spaces/invite-requests/decline', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    const body = await input(c, ['token']);
    const { row, tokenHash } = await requestForManager(c, who, body.token);
    if (!(await declineInviteRequest(db(c), tokenHash, who.user.id, now(c)))) throw notFound('request');
    await audit(c, { type: 'invite_request_declined', spaceId: null, actorUserId: who.user.id, targetUserId: row.requester_user_id });
    return c.json({ ok: true });
  });

  // ---- one space -------------------------------------------------------------------------------

  // GET /spaces/:spaceId - members see the space; the owner and managers also see members, requests, invitations.
  app.get('/spaces/:spaceId', async (c) => {
    const who = await signedIn(c);
    await readLimits(c, who);
    return c.json({ space: await spaceView(c, await access(c, who)) });
  });

  // POST /spaces/:spaceId/rename { name } - the owner.
  app.post('/spaces/:spaceId/rename', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    const a = await access(c, who);
    need(a, 'owner');
    const name = readSpaceName(await input(c, ['name']));
    if (!(await renameSpace(db(c), a.space.id, name, a.actor, now(c)))) throw raced();
    await audit(c, { type: 'space_renamed', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: viaSiteManager(a, 'owner') });
    return c.json({ space: await freshView(c, who) });
  });

  // POST /spaces/:spaceId/invite-code - a new invite code; the old one stops working. Owner and managers.
  app.post('/spaces/:spaceId/invite-code', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    const a = await access(c, who);
    need(a, 'members');
    await input(c, []);
    const code = await regenerateInviteCode(db(c), a.space.id, a.actor, now(c));
    if (!code) throw raced();
    await audit(c, { type: 'invite_code_regenerated', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: viaSiteManager(a, 'members') });
    return c.json({ inviteCode: formatInviteCode(code) });
  });

  // POST /spaces/:spaceId/join-approval { on: boolean } - 🚪 "New members by code need approval" (2026-12-09, the signed-in
  // night test: a posted invite code let anyone in). Owner and managers. On: the code makes a join request (POST
  // /spaces/join); off (the default): in at once, as before.
  app.post('/spaces/:spaceId/join-approval', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    const a = await access(c, who);
    need(a, 'members');
    const body = await input(c, ['on']);
    if (typeof body.on !== 'boolean') throw invalidInput('on', 'on is true or false.');
    if ((a.space.join_approval === 1) !== body.on) {
      if (!(await setJoinApproval(db(c), a.space.id, body.on, a.actor, now(c)))) throw raced();
      await audit(c, { type: 'join_approval_changed', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: viaSiteManager(a, 'members'), detail: body.on ? 'on' : 'off' });
    }
    return c.json({ joinApproval: body.on });
  });

  // POST /spaces/:spaceId/joins/seen - 🔔 the owner or a manager has seen who came in by the code, or asked: their notice
  // (the space view's joinNotices, GET /spaces' newJoins) starts again from now. A super manager who isn't a member has
  // nothing to keep: 200 all the same.
  app.post('/spaces/:spaceId/joins/seen', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    const a = await access(c, who);
    need(a, 'members');
    await input(c, []);
    if (a.role !== null) await markJoinsSeen(db(c), a.space.id, who.user.id, now(c));
    return c.json({ ok: true });
  });

  // POST /spaces/:spaceId/transfer { userId } - offers the space to another member (a manager or player). Owner or
  // site manager. It waits for their Accept (security review 2026-12-07, finding 6): 202 { handover, space }.
  app.post('/spaces/:spaceId/transfer', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    const a = await access(c, who);
    need(a, 'owner');
    const body = await input(c, ['userId']);
    if (!isId(body.userId)) throw invalidInput('userId', 'Choose a member of this Club.');
    const target = body.userId;
    const role = await memberRole(db(c), a.space.id, target);
    if (role === null) throw notFound('member');
    if (role === 'owner') throw new ApiError(409, 'conflict', 'That member already owns this Club.');
    if ((await countAllowanceUsed(db(c), target)) >= h.deps(c).config.maxSpacesPerUser) {
      throw limitReached('That member owns as many Clubs as anyone can.');
    }
    const offer = await offerHandover(db(c), { spaceId: a.space.id, toUserId: target, actor: a.actor, now: now(c) });
    if (!offer) throw raced();
    await audit(c, { type: 'handover_offered', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: viaSiteManager(a, 'owner'), targetUserId: target });
    return c.json(
      { handover: { toUserId: offer.to_user_id, offeredBy: offer.offered_by, createdAt: offer.created_at, expiresAt: offer.expires_at }, space: await freshView(c, who) },
      202,
    );
  });

  // POST /spaces/:spaceId/transfer/accept - the member a hand-over was offered to takes the Club: they're the owner,
  // the old owner a manager.
  app.post('/spaces/:spaceId/transfer/accept', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    const a = await access(c, who);
    await input(c, []);
    if (a.role === null) throw notFound('hand-over');
    const offer = await handoverOf(db(c), a.space.id, now(c));
    if (!offer || offer.to_user_id !== who.user.id) throw notFound('hand-over');
    if ((await countAllowanceUsed(db(c), who.user.id)) >= h.deps(c).config.maxSpacesPerUser) {
      throw limitReached(`You own as many Clubs as anyone can (${h.deps(c).config.maxSpacesPerUser}). Delete or hand one over first.`);
    }
    const previous = await acceptHandover(db(c), { spaceId: a.space.id, userId: who.user.id, maxOwned: h.deps(c).config.maxSpacesPerUser, now: now(c) });
    if (!previous) throw raced();
    await audit(c, { type: 'owner_transferred', spaceId: a.space.id, actorUserId: who.user.id, targetUserId: who.user.id, detail: `previous:${previous}` });
    return c.json({ space: await freshView(c, who) });
  });

  // POST /spaces/:spaceId/transfer/decline - the member it was offered to says no.
  app.post('/spaces/:spaceId/transfer/decline', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    const a = await access(c, who);
    await input(c, []);
    if (a.role === null || !(await dropHandover(db(c), { spaceId: a.space.id, by: 'target', actor: a.actor }))) throw notFound('hand-over');
    await audit(c, { type: 'handover_declined', spaceId: a.space.id, actorUserId: who.user.id, targetUserId: who.user.id });
    return c.json({ ok: true });
  });

  // POST /spaces/:spaceId/transfer/cancel - the owner (or a site manager) takes the offer back.
  app.post('/spaces/:spaceId/transfer/cancel', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    const a = await access(c, who);
    need(a, 'owner');
    await input(c, []);
    if (!(await dropHandover(db(c), { spaceId: a.space.id, by: 'owner', actor: a.actor }))) throw notFound('hand-over');
    await audit(c, { type: 'handover_cancelled', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: viaSiteManager(a, 'owner') });
    return c.json({ ok: true });
  });

  // POST /spaces/:spaceId/leave - any member but the owner (who transfers first).
  app.post('/spaces/:spaceId/leave', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    const a = await access(c, who);
    await input(c, []);
    if (a.role === null) throw notFound('membership');
    if (a.role === 'owner') {
      throw new ApiError(409, 'owner_must_transfer', 'You own this Club: hand it over to another member (or delete it) before leaving.');
    }
    if (!(await leaveSpace(db(c), a.space.id, who.user.id, now(c)))) throw raced();
    await audit(c, { type: 'member_left', spaceId: a.space.id, actorUserId: who.user.id, targetUserId: who.user.id, detail: a.role });
    return c.body(null, 204);
  });

  // POST /spaces/:spaceId/delete - soft delete (purged after 30 days). Owner or site manager.
  app.post('/spaces/:spaceId/delete', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    const a = await access(c, who);
    need(a, 'owner');
    await input(c, []);
    const at = now(c);
    if (!(await softDeleteSpace(db(c), a.space.id, a.actor, at))) throw raced();
    await audit(c, { type: 'space_deleted', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: viaSiteManager(a, 'owner') });
    return c.json({ ok: true, deletedAt: at, purgeAt: at + PURGE_AFTER_MS });
  });

  // GET /spaces/:spaceId/events?before=&limit=&kind=&actor=&player= - the space's audit trail. Owner, managers, site
  // managers. kind: one or more of src/activity.ts ACTIVITY_KINDS, comma-separated; actor: who did it (an account
  // id); player: the player it's about (finding A7: "filters by person, by kind").
  function eventFilter(c: Ctx): EventFilter {
    const kinds = readKinds(c.req.query('kind'));
    if (kinds === null) throw invalidInput('kind', `One or more of: ${Object.keys(ACTIVITY_KINDS).join(', ')}.`);
    const actor = c.req.query('actor');
    const player = c.req.query('player');
    if (actor !== undefined && actor !== '' && !isId(actor)) throw invalidInput('actor', 'Not an account id.');
    if (player !== undefined && player !== '' && !isId(player)) throw invalidInput('player', 'Not a player id.');
    return { kinds, actorUserId: actor ? actor : null, targetPlayerId: player ? player : null };
  }
  // GET /spaces/:spaceId/events?before=&limit= - the space's audit trail. Owner, managers, site managers.
  app.get('/spaces/:spaceId/events', async (c) => {
    const who = await signedIn(c);
    await readLimits(c, who);
    const a = await access(c, who);
    need(a, 'members');
    return c.json(await eventsPage(c, a.space.id));
  });

  async function eventsPage(c: Ctx, spaceId: string | null) {
    const before = queryInt(c, 'before', Number.MAX_SAFE_INTEGER, 1, Number.MAX_SAFE_INTEGER);
    const limit = queryInt(c, 'limit', 50, 1, MAX_PAGE);
    const rows = await listSpaceEvents(db(c), spaceId, before, limit, eventFilter(c));
    const last = rows[rows.length - 1];
    const events = rows.map(eventJson);
    await enrichEvents(db(c), events);
    return { events, before: rows.length === limit && last ? last.id : null };
  }

  // ---- requests --------------------------------------------------------------------------------

  // POST /spaces/:spaceId/request-manager { kind?: 'manager' | 'starter' } - a member asks to be a manager (a player or
  // a 🎱 game starter - 2026-12-09, the signed-in night test: a game starter asking was told "You already manage this
  // Club"), or a player asks to be a game starter (kind 'starter': the owner or a manager approves it).
  app.post('/spaces/:spaceId/request-manager', async (c) => {
    const who = await signedIn(c);
    await h.limit(c, ['spaceRequestIp', h.ipSubject(c)], ['spaceRequestUser', who.user.id]);
    const a = await access(c, who);
    const body = await input(c, ['kind']);
    const kind = readChoice(body, 'kind', ['manager', 'starter'] as const, 'manager');
    if (a.role === null) throw notFound();
    if (a.role === 'owner' || a.role === 'manager') throw new ApiError(409, 'already_member', 'You already manage this Club.');
    if (kind === 'starter' && a.role === 'starter') throw new ApiError(409, 'already_member', "You're a game starter here already.");
    return makeRequest(c, who, { id: a.space.id, name: a.space.name }, kind);
  });

  async function decide(c: Ctx, approve: boolean): Promise<Response> {
    const who = await signedIn(c);
    await manageLimits(c, who);
    const a = await access(c, who);
    need(a, 'members');
    const body = await input(c, approve ? ['role'] : []);
    const id = param(c, 'requestId');
    const request: RequestRow | null = isId(id) ? await findRequest(db(c), a.space.id, id) : null;
    if (!request) throw notFound('request');
    if (request.status !== 'pending') throw new ApiError(409, 'not_pending', 'This request was already answered.');
    const perm: Perm = request.kind === 'manager' ? 'managers' : 'members';
    if (!can(a, perm)) throw forbidden('Only the owner of the Club (or a site manager) can answer a manager request.');
    if (request.user_id === who.user.id) {
      throw new ApiError(403, 'cannot_decide_own_request', 'Someone else has to answer your own request.');
    }
    if (approve && (await memberRole(db(c), a.space.id, request.user_id)) === null) {
      if ((await countMembers(db(c), a.space.id)) >= MAX_MEMBERS_PER_SPACE) throw limitReached('This Club is full.');
      if ((await countMemberships(db(c), request.user_id)) >= MAX_MEMBERSHIPS_PER_USER) {
        throw limitReached('That person is in too many Clubs already.');
      }
    }
    // (a "let me in" approved as a 🎱 game starter: { role: "starter" } - a player otherwise)
    const joinRole = approve && request.kind === 'join' ? readChoice(body, 'role', ['player', 'starter'] as const, 'player') : 'player';
    const done = approve ? await approveRequest(db(c), request, a.actor, now(c), joinRole) : await denyRequest(db(c), request, a.actor, now(c));
    if (!done) {
      const again = await findRequest(db(c), a.space.id, request.id);
      if (again && again.status !== 'pending') throw new ApiError(409, 'not_pending', 'This request was already answered.');
      throw raced();
    }
    await audit(c, {
      type: approve ? 'request_approved' : 'request_denied',
      spaceId: a.space.id,
      actorUserId: who.user.id,
      viaSiteManager: viaSiteManager(a, perm),
      targetUserId: request.user_id,
      detail: request.kind,
    });
    if (approve && request.kind === 'join') await linkOwnPlayer(c, a.space.id, request.user_id);
    // (a game starter named by a manager - a "let me in" approved as one, or 🎱 an "ask to be a game starter" approved:
    // the owner is emailed, as for every game starter a manager names)
    if (joinRole === 'starter' || (approve && request.kind === 'starter')) notifyStarterNamed(c, a);
    return c.json({ request: { id: request.id, kind: request.kind, status: approve ? 'approved' : 'denied' } });
  }

  // POST /spaces/:spaceId/requests/:requestId/approve | deny - join requests: owner and managers;
  // manager requests: the owner (and site managers). Never your own.
  app.post('/spaces/:spaceId/requests/:requestId/approve', (c) => decide(c, true));
  app.post('/spaces/:spaceId/requests/:requestId/deny', (c) => decide(c, false));

  // ---- members ---------------------------------------------------------------------------------

  async function targetMember(c: Ctx, a: Access): Promise<{ userId: string; role: SpaceRole }> {
    const id = param(c, 'userId');
    const role = isId(id) ? await memberRole(db(c), a.space.id, id) : null;
    if (!id || role === null) throw notFound('member');
    return { userId: id, role };
  }

  // POST /spaces/:spaceId/members/:userId/role { role: 'manager' | 'starter' | 'player' } - to or from manager: the
  // owner or a site manager; between 🎱 game starter and player: the managers too.
  app.post('/spaces/:spaceId/members/:userId/role', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    const a = await access(c, who);
    need(a, 'members');
    const body = await input(c, ['role']);
    const role = readChoice(body, 'role', ['manager', 'starter', 'player'] as const);
    const target = await targetMember(c, a);
    if (target.userId === who.user.id) throw forbidden("You can't change your own role.");
    if (target.role === 'owner') throw forbidden("The owner's role only changes by handing the Club over (transfer).");
    const perm: Perm = role === 'manager' || target.role === 'manager' ? 'managers' : 'members';
    if (!can(a, perm)) throw forbidden('Only the owner of the Club can name a manager or change one.');
    if (target.role !== role) {
      if (!(await setMemberRole(db(c), a.space.id, target.userId, role, a.actor, now(c), target.role))) throw raced();
      await audit(c, {
        type: 'member_role_changed',
        spaceId: a.space.id,
        actorUserId: who.user.id,
        viaSiteManager: viaSiteManager(a, perm),
        targetUserId: target.userId,
        detail: `${target.role}->${role}`,
      });
      if (role === 'starter') notifyStarterNamed(c, a);
    }
    return c.json({ member: { userId: target.userId, role } });
  });

  // POST /spaces/:spaceId/members/:userId/remove - players: owner and managers; managers: the owner.
  app.post('/spaces/:spaceId/members/:userId/remove', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    const a = await access(c, who);
    need(a, 'members');
    await input(c, []);
    const target = await targetMember(c, a);
    if (target.userId === who.user.id) throw forbidden('To leave the Club yourself, use leave.');
    if (target.role === 'owner') throw forbidden("The owner can't be removed: the Club can be handed over (transfer) instead.");
    const perm: Perm = target.role === 'manager' ? 'managers' : 'members';
    if (!can(a, perm)) throw forbidden('Only the owner of the Club can remove a manager.');
    if (!(await removeMember(db(c), a.space.id, target.userId, target.role, a.actor, now(c)))) throw raced();
    await audit(c, {
      type: 'member_removed',
      spaceId: a.space.id,
      actorUserId: who.user.id,
      viaSiteManager: viaSiteManager(a, perm),
      targetUserId: target.userId,
      detail: target.role,
    });
    return c.body(null, 204);
  });

  // POST /spaces/:spaceId/members/:userId/player { playerName: string | null } - links a member to a
  // roster player name (null unlinks). Owner and managers.
  app.post('/spaces/:spaceId/members/:userId/player', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    const a = await access(c, who);
    need(a, 'members');
    const body = await input(c, ['playerName']);
    const target = await targetMember(c, a);
    const via = viaSiteManager(a, 'members');
    if (body.playerName === null) {
      if (await removePlayerLink(db(c), a.space.id, target.userId, a.actor)) {
        await audit(c, { type: 'player_unlinked', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: via, targetUserId: target.userId });
      }
      return c.json({ member: { userId: target.userId, playerName: null } });
    }
    // (🔤 2026-12-09, src/name-lookalikes.ts: a name mixing alphabets in a word, or one B5.2 below would put on the roster
    // next to a player whose name it looks like - refused, recorded in the Club's Activity, as an Add of it would be)
    const playerName = readPlayerNameAsTyped(body);
    const known = await db(c).prepare('SELECT 1 AS x FROM club_players WHERE space_id = ?1 AND name_key = ?2 AND declined_at IS NULL LIMIT 1').bind(a.space.id, nameKey(playerName)).first();
    const like = known ? null : await rosterLookalike(db(c), a.space.id, playerName);
    if (like) {
      await audit(c, { type: 'name_lookalike_refused', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: via, targetPlayerId: like.playerId, detail: 'lookalike' });
      throw lookalikeError(playerName, like.name, 'playerName');
    }
    // (a name on the roster already - one from before this rule - links as it always did)
    if (!known && mixedScriptWord(playerName) !== null) {
      await audit(c, { type: 'name_lookalike_refused', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: via, detail: 'mixed' });
      throw mixedScriptsError('playerName');
    }
    try {
      if (!(await setPlayerLink(db(c), a.space.id, target.userId, playerName, a.actor, now(c)))) throw raced();
    } catch (err) {
      if (err instanceof PlayerNameTakenError) {
        throw new ApiError(409, 'conflict', 'That player name is already linked to another member.', { field: 'playerName' });
      }
      throw err;
    }
    await audit(c, { type: 'player_linked', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: via, targetUserId: target.userId });
    // (B5.2, the owner, 2026-12-09: "put the name on the roster when 'Player name…' names someone not on it" - a new
    // roster player, linked to the member's account when they have no player of their own yet: nothing to take over)
    const onRoster = await db(c)
      .prepare('SELECT 1 AS x FROM club_players WHERE space_id = ?1 AND name_key = ?2 AND declined_at IS NULL LIMIT 1')
      .bind(a.space.id, nameKey(playerName))
      .first<{ x: number }>();
    if (!onRoster) {
      let made: string | null = null;
      try {
        made = await createRosterPlayer(db(c), { spaceId: a.space.id, name: playerName, email: null, phone: null, actor: a.actor, now: now(c) });
      } catch (err) {
        if (!(err instanceof NameTakenError)) throw err; // (on it a moment ago: nothing to add)
      }
      if (made) {
        await audit(c, { type: 'club_player_added', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: via, targetPlayerId: made, detail: 'new' });
        if (await linkMemberToNewPlayer(db(c), { playerId: made, spaceId: a.space.id, userId: target.userId, now: now(c) })) {
          await audit(c, { type: 'player_account_linked', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: via, targetUserId: target.userId, targetPlayerId: made });
        }
      }
    }
    return c.json({ member: { userId: target.userId, playerName } });
  });

  // ---- invitations by email --------------------------------------------------------------------

  // POST /spaces/:spaceId/invites { email, role?: 'player' | 'manager', playerName? } - always the same answer,
  // whether the address has an account, is a member already or not (no enumeration). The invitation becomes a
  // membership by itself once that address signs in (joinInvitedSpaces), linked to `playerName` if it's free -
  // "➕ Add players from your contacts" on /manage.
  app.post('/spaces/:spaceId/invites', async (c) => {
    const who = await signedIn(c);
    await h.limit(c, ['spaceInviteIp', h.ipSubject(c)], ['spaceInviteUser', who.user.id]);
    const a = await access(c, who);
    need(a, 'members');
    const body = await input(c, ['email', 'role', 'playerName']);
    const email = readEmail(body);
    const role = readChoice(body, 'role', ['player', 'starter', 'manager'] as const, 'player');
    const playerName = readOptionalPlayerName(body);
    const perm: Perm = role === 'manager' ? 'managers' : 'members';
    if (!can(a, perm)) throw forbidden('Only the owner of the Club can invite a manager.');
    if ((await countPendingInvites(db(c), a.space.id, now(c))) >= MAX_PENDING_INVITES_PER_SPACE) {
      throw limitReached(`At most ${MAX_PENDING_INVITES_PER_SPACE} invitations can wait at once. Revoke some first.`);
    }
    const invite = await upsertInvite(db(c), { spaceId: a.space.id, email, role, actor: a.actor, now: now(c), playerName });
    if (!invite) throw raced();
    // (the role, then the invitation - its masked address is read for Activity from space_invites, never copied here)
    await audit(c, { type: 'invite_created', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: viaSiteManager(a, perm), detail: `${role};invite:${invite.id}` });
    if (role === 'starter') notifyStarterNamed(c, a);
    // Sent whether or not the address has an account (the answer is the same either way); at most 3 a day to one address.
    const d = h.deps(c);
    // (2026-12-09, the signed-in night test: the Club's number, the role, who invited - their role there, never their
    // name - and what to do; the recipient greeted by their own account name when the address has a confirmed one)
    const by = a.role === 'owner' ? 'owner' : a.role === 'manager' ? 'manager' : 'super';
    const serial = formatSerial(a.space.serial);
    h.afterAnswer(c, 'invitation email', async () => {
      if (!(await hitRateLimit(d.db, 'inviteEmailAddress', email, d.now(), d.rateLimits ?? RATE_LIMITS)).allowed) return;
      const ownName = await confirmedAccountName(d.db, email);
      await d.email.send(spaceInviteEmail(email, `${d.config.appOrigin}/manage`, { serial, role, by, ownName }));
    });
    return c.json({ invite: inviteJson(invite) }, 202);
  });

  // POST /spaces/:spaceId/invites/:inviteId/revoke - player invitations: owner and managers; manager invitations: the owner.
  app.post('/spaces/:spaceId/invites/:inviteId/revoke', async (c) => {
    const who = await signedIn(c);
    await manageLimits(c, who);
    const a = await access(c, who);
    need(a, 'members');
    await input(c, []);
    const id = param(c, 'inviteId');
    const invite = isId(id) ? await findInviteInSpace(db(c), a.space.id, id) : null;
    if (!invite) throw notFound('invitation');
    if (invite.status !== 'pending') throw new ApiError(409, 'not_pending', 'This invitation was already answered or revoked.');
    const perm: Perm = invite.role === 'manager' ? 'managers' : 'members';
    if (!can(a, perm)) throw forbidden('Only the owner of the Club can revoke a manager invitation.');
    if (!(await revokeInvite(db(c), invite, a.actor, now(c)))) throw raced();
    await audit(c, { type: 'invite_revoked', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: viaSiteManager(a, perm), detail: invite.role });
    return c.json({ ok: true });
  });

  // ---- documents (the synced data) -------------------------------------------------------------

  // GET /spaces/:spaceId/docs/changes?since=0&limit=100&values=1 - documents written after change
  // number `since`, oldest first. Any member - a player never gets a managers-only document ("private:"
  // keys): not its value, not its key, not its tombstone; their change numbers are gaps to a player.
  app.get('/spaces/:spaceId/docs/changes', async (c) => {
    const who = await signedIn(c);
    await readLimits(c, who);
    const a = await access(c, who);
    need(a, 'read');
    const values = (c.req.query('values') ?? '1') !== '0';
    const since = queryInt(c, 'since', 0, 0, Number.MAX_SAFE_INTEGER);
    const limit = queryInt(c, 'limit', 100, 1, values ? MAX_CHANGES_LIMIT : MAX_CHANGES_LIMIT_NO_VALUES);
    const space = a.space;
    // Deletions this device may not have heard of were forgotten (or the cursor isn't this space's).
    if (since > space.seq || (since > 0 && since < space.purged_seq)) {
      return c.json({ seq: space.seq, next: 0, more: false, resync: true, docs: [] });
    }
    const rows = await changedDocs(db(c), space.id, since, limit, can(a, 'private'));
    const chosen = values ? withinBudget(rows, ANSWER_VALUE_BUDGET) : rows;
    const more = chosen.length < rows.length || rows.length === limit;
    const lastSeq = chosen[chosen.length - 1]?.seq ?? since;
    const next = more ? lastSeq : Math.max(lastSeq, space.seq, since);
    let docs: string[];
    if (values) {
      const found = await docValues(db(c), space.id, chosen.map((d) => d.key));
      // (a document written again since the first read comes back newer, with its newer seq: harmless)
      docs = chosen.map((d) => {
        const v = found.get(d.key);
        return v ? docJson(v, v.value, true) : docJson({ ...d, deleted: true }, null, true);
      });
    } else {
      docs = chosen.map((d) => docJson(d, null, false));
    }
    return rawJson(c, 200, { seq: Math.max(space.seq, lastSeq), next, more, resync: false }, 'docs', docs);
  });

  // POST /spaces/:spaceId/docs/get { keys: [...] } - some documents with their values. Any member - a
  // managers-only key asked for by a player comes back in `missing`, exactly as a key never written
  // (whether it exists or not: nothing to tell them apart).
  app.post('/spaces/:spaceId/docs/get', async (c) => {
    const who = await signedIn(c);
    await readLimits(c, who);
    const a = await access(c, who);
    need(a, 'read');
    const body = await input(c, ['keys']);
    const keys = body.keys;
    if (!Array.isArray(keys) || keys.length === 0 || keys.length > MAX_GET_KEYS) {
      throw invalidInput('keys', `Ask for 1 to ${MAX_GET_KEYS} keys at a time.`);
    }
    keys.forEach((k, i) => {
      if (typeof k !== 'string' || !DOC_KEY.test(k)) throw invalidInput(`keys[${i}]`, 'A key is 1-200 characters of letters, digits and . _ : - only.');
    });
    const wanted = [...new Set(keys as string[])];
    const seesPrivate = can(a, 'private');
    // (never even looked up for a player: their answer can't depend on whether one exists)
    const meta = await docMeta(db(c), a.space.id, seesPrivate ? wanted : wanted.filter((k) => !isPrivateDocKey(k)));
    const present = wanted.map((k) => meta.get(k)).filter((m): m is DocMeta => m !== undefined);
    const chosen = withinBudget(present, ANSWER_VALUE_BUDGET);
    const chosenKeys = new Set(chosen.map((d) => d.key));
    const found = await docValues(db(c), a.space.id, [...chosenKeys]);
    const docs = chosen.map((d) => {
      const v = found.get(d.key);
      return v ? docJson(v, v.value, true) : docJson({ ...d, deleted: true }, null, true);
    });
    return rawJson(
      c,
      200,
      {
        seq: a.space.seq,
        missing: wanted.filter((k) => !meta.has(k)),
        omitted: present.filter((d) => !chosenKeys.has(d.key)).map((d) => d.key),
      },
      'docs',
      docs,
    );
  });

  // POST /spaces/:spaceId/docs/write { ops: [{ key, baseVersion, value } | { key, baseVersion, delete: true }] }
  // - all or nothing. Owner, managers, site managers; 🎱 game starters only their board's two documents (starterOps).
  app.post('/spaces/:spaceId/docs/write', async (c) => {
    const who = await signedIn(c);
    await h.limit(c, ['spaceWriteIp', h.ipSubject(c)], ['spaceWriteUser', who.user.id]);
    const a = await access(c, who);
    need(a, 'games');
    const body = await writeInput(c);
    const ops = readOps(body);
    // (🔒 a managers-only document among them - contacts, camera samples, Recover Data copies: never a game starter's)
    if (ops.some((o) => isPrivateDocKey(o.key))) need(a, 'private');
    if (!can(a, 'write')) starterOps(ops);
    const d = h.deps(c);
    const outcome = await writeDocs(d.db, {
      spaceId: a.space.id,
      actor: a.actor,
      ops,
      now: d.now(),
      quotaBytes: d.config.spaceQuotaBytes,
      totalBytes: d.config.spacesTotalBytes,
    });
    switch (outcome.kind) {
      case 'ok':
        return c.json({ seq: outcome.seq, docs: outcome.docs });
      case 'conflict': {
        const chosen = withinBudget(outcome.conflicts.filter((x) => !x.deleted), CONFLICT_VALUE_BUDGET);
        const found: Map<string, DocWithValue> = await docValues(d.db, a.space.id, chosen.map((x) => x.key));
        const docs = outcome.conflicts.map((x) => {
          const v = found.get(x.key);
          if (v) return docJson(v, v.value, true);
          if (x.deleted) return docJson(x, null, true);
          return `${docJson(x, null, false).slice(0, -1)},"valueOmitted":true}`;
        });
        return rawJson(
          c,
          409,
          { error: 'conflict', message: 'Some documents changed since you read them. Nothing was written.' },
          'conflicts',
          docs,
        );
      }
      case 'quota':
        throw new ApiError(413, 'quota_exceeded', 'This Club is full: it has no room for this much more data.', {
          details: { quotaBytes: d.config.spaceQuotaBytes, sizeBytes: outcome.sizeBytes, adding: outcome.adding },
        });
      case 'docs_limit':
        throw limitReached('This Club has as many documents as it can hold.');
      case 'storage_full':
        throw new ApiError(507, 'storage_full', 'The online database is full. Nothing was written; please tell the site manager.');
      case 'gone': {
        need(await access(c, who), 'games'); // answers 404 or 403 as it now stands
        throw raced();
      }
      case 'busy':
        throw new ApiError(503, 'busy', 'Others are writing to this Club right now. Try again in a moment.', { retryAfter: 1 });
    }
  });

  // ---- site managers (ADMIN_EMAILS) ------------------------------------------------------------

  async function siteManager(c: Ctx): Promise<Who> {
    const who = await signedIn(c);
    if (!who.actor.siteManager) {
      // Only the person whose (confirmed) address is in ADMIN_EMAILS, or who was named a super manager, sees how to
      // switch it on.
      const d = h.deps(c);
      if (hasAdminAddress(d.config, who.user) || (await superManagerSetupNeeded(d.db, d.config, who.user))) {
        throw forbidden('To use super-manager rights, choose a new password once with "Forgot password" (it proves this address is yours), then sign in again.');
      }
      throw forbidden('This is for super managers only.');
    }
    await h.limit(c, ['adminUser', who.user.id]);
    return who;
  }

  // GET /admin/spaces?q=&deleted=any|only|none&limit=&cursor=
  app.get('/admin/spaces', async (c) => {
    await siteManager(c);
    const q = querySearch(c);
    const deleted = c.req.query('deleted') ?? 'any';
    if (deleted !== 'any' && deleted !== 'only' && deleted !== 'none') throw invalidInput('deleted', 'deleted must be any, only or none.');
    const limit = queryInt(c, 'limit', 50, 1, MAX_PAGE);
    const after = decodeCursor(c, 'ns') as [number, string] | null;
    const rows = await adminListSpaces(db(c), { q, serial: q ? parseSerial(q) : null, deleted, after, limit });
    const last = rows[rows.length - 1];
    // (🚩 what makes a Club look made up, who's behind it, and what was looked at - src/club-flags.ts; ✅ / ⏳ / 🚫 who
    // changed its ratings last)
    const flags = await clubFlagReports(db(c), rows.map((s) => ({ id: s.id, createdAt: s.created_at })), now(c));
    const trail = await ratingsChanges(db(c), rows.map((s) => s.id));
    return c.json({
      spaces: rows.map((s) => ({
        id: s.id,
        name: s.name,
        serial: formatSerial(s.serial),
        gameCount: s.game_count,
        ratingsMode: s.ratings_mode,
        ...ratingsChangeJson(trail.get(s.id)),
        deletedReason: s.deleted_reason,
        graveyardCount: s.graveyard_count,
        ...flagJson(flags.get(s.id)),
        owner: s.owner_user_id ? { userId: s.owner_user_id, email: s.owner_email, name: s.owner_name } : null,
        memberCount: s.member_count,
        managerCount: s.manager_count,
        seq: s.seq,
        sizeBytes: s.size_bytes,
        docCount: s.doc_count,
        createdAt: s.created_at,
        updatedAt: s.updated_at,
        deletedAt: s.deleted_at,
        purgeAt: s.deleted_at === null ? null : s.deleted_at + PURGE_AFTER_MS,
      })),
      cursor: rows.length === limit && last ? encodeCursor([last.created_at, last.id]) : null,
    });
  });

  // GET /admin/spaces/:spaceId - one space as its owner sees it, deleted or not.
  app.get('/admin/spaces/:spaceId', async (c) => {
    const who = await siteManager(c);
    const a = await access(c, who, { allowDeleted: true });
    const summary = await adminFindSpace(db(c), a.space.id);
    const view = await spaceView(c, a);
    return c.json({
      space: {
        ...view,
        owner: summary?.owner_user_id ? { userId: summary.owner_user_id, email: summary.owner_email, name: summary.owner_name } : null,
        deletedAt: a.space.deleted_at,
      },
    });
  });

  // POST /admin/spaces/:spaceId/restore - brings a deleted space back (before its purge).
  app.post('/admin/spaces/:spaceId/restore', async (c) => {
    const who = await siteManager(c);
    const a = await access(c, who, { allowDeleted: true });
    await input(c, []);
    if (a.space.deleted_at === null) throw new ApiError(409, 'conflict', 'This Club is not deleted.');
    if (!(await restoreSpace(db(c), a.space.id, now(c)))) throw raced();
    await audit(c, { type: 'space_restored', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: true });
    // (🪦 the players its deletion sent to the Graveyard come back with it, their games counted again)
    const back = await restoreGraveyardOfClub(db(c), a.space.id, now(c));
    if (back) await audit(c, { type: 'players_restored', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: true, detail: String(back) });
    const settled = await settleRatings(db(c), now(c));
    return c.json({ space: await freshView(c, who), playersRestored: back, ratingsPending: !settled.done });
  });

  // ---- 🛡 made-up Clubs kept out of the ratings (2026-12-09, the owner: "i need as a super admin to be able to delete a
  // club. this club should go in the graveyard till completely deleted. when i do so, i want to be able to keep or delete
  // the players of these clubs. if I delete them, they are to go to the graveyard, i need to be able to delete all the
  // ratings related to these players, this is in case some admin creates a fake club and use fake players to hack the
  // system") - super managers only. Ratings aren't deleted: the games stop counting, and every rating is worked out
  // again without them (src/club-store.ts gameCountsSql / recountStatements) - so a real player who beat made-up ones
  // loses what they gave, too. ----

  // POST /admin/spaces/:spaceId/ratings { mode: 'counted' | 'pending' | 'excluded' } - ✅ approve, ⏳ wait, 🚫 leave out.
  app.post('/admin/spaces/:spaceId/ratings', async (c) => {
    const who = await siteManager(c);
    const a = await access(c, who);
    const body = await input(c, ['mode']);
    const mode = readChoice(body, 'mode', ['counted', 'pending', 'excluded'] as const);
    if (a.space.ratings_mode !== mode) {
      if (!(await setRatingsMode(db(c), a.space.id, mode, now(c)))) throw raced();
      await audit(c, { type: 'space_ratings_changed', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: true, detail: `${a.space.ratings_mode}->${mode}` });
    }
    const settled = await settleRatings(db(c), now(c));
    // ("Approved by Sam, Dec 9 3:25 AM" - the trail the page shows under the Club)
    return c.json({ ratingsMode: mode, ratingsPending: !settled.done, ...ratingsChangeJson((await ratingsChanges(db(c), [a.space.id])).get(a.space.id)) });
  });

  // ---- 🚩 "✓ Looked at it" (2026-12-09, the signed-in night test - the owner: "Add ✓ Looked at it, which hides a flag
  // until new evidence arrives") - super managers only. The evidence kept is the server's own, worked out now (never
  // from the body): the flag stays hidden until something new is behind it (src/club-flags.ts). ----

  /** A flag code from the path (ours: lower case and _), or 404. */
  function flagCode(c: Ctx): string {
    const code = param(c, 'code') ?? '';
    if (!/^[a-z][a-z_]{0,39}$/.test(code)) throw notFound();
    return code;
  }
  async function flagsNow(c: Ctx, a: Access) {
    const report = (await clubFlagReports(db(c), [{ id: a.space.id, createdAt: a.space.created_at }], now(c))).get(a.space.id);
    return flagJson(report);
  }

  // POST /admin/spaces/:spaceId/flags/:code/review {} - ✓ Looked at it: hidden until its evidence grows.
  app.post('/admin/spaces/:spaceId/flags/:code/review', async (c) => {
    const who = await siteManager(c);
    const a = await access(c, who);
    const code = flagCode(c);
    await input(c, []);
    if (!(await reviewFlag(db(c), { id: a.space.id, createdAt: a.space.created_at }, code, who.user.id, now(c)))) {
      throw new ApiError(409, 'conflict', 'This flag isn\'t up on the Club any more.');
    }
    return c.json(await flagsNow(c, a));
  });

  // POST /admin/spaces/:spaceId/flags/:code/reopen {} - a look taken back: the flag shown again.
  app.post('/admin/spaces/:spaceId/flags/:code/reopen', async (c) => {
    const who = await siteManager(c);
    const a = await access(c, who);
    const code = flagCode(c);
    await input(c, []);
    if (!(await reopenFlag(db(c), a.space.id, code))) throw new ApiError(409, 'conflict', 'Nobody marked this flag as looked at.');
    return c.json(await flagsNow(c, a));
  });

  // GET /admin/spaces/:spaceId/players - a Club's players as its deletion would touch them: their games there and in
  // other live Clubs (with those Clubs), an account, contact details, already in the 🪦 Graveyard.
  app.get('/admin/spaces/:spaceId/players', async (c) => {
    const who = await siteManager(c);
    const a = await access(c, who, { allowDeleted: true });
    const rows = await clubPlayersImpact(db(c), a.space.id);
    return c.json({
      players: rows.map((r) => {
        let others: Array<{ id: string; name: string }> = [];
        try {
          others = (JSON.parse(r.other_clubs || '[]') as Array<[string, string]>).filter((x) => Array.isArray(x) && x[0]).map(([id, name]) => ({ id, name }));
        } catch {
          others = [];
        }
        return {
          playerId: r.player_id,
          name: r.name,
          active: r.active === 1,
          hasAccount: r.has_account === 1,
          hasContact: r.has_contact === 1,
          gamesHere: r.games_here,
          gamesElsewhere: r.games_elsewhere,
          otherClubs: others,
          inGraveyard: r.in_graveyard === 1,
        };
      }),
    });
  });

  // GET /admin/spaces/:spaceId/graveyard - the players its deletion sent to the 🪦 Graveyard.
  app.get('/admin/spaces/:spaceId/graveyard', async (c) => {
    const who = await siteManager(c);
    const a = await access(c, who, { allowDeleted: true });
    const rows = await graveyardOfClub(db(c), a.space.id);
    return c.json({ players: rows.map((r) => ({ playerId: r.player_id, name: r.name, deletedAt: r.deleted_at })) });
  });

  // POST /admin/spaces/:spaceId/delete { reason, deletePlayers: [playerId] } - 🗑 the Club to the 🪦 Graveyard (30 days,
  // restorable), its games out of every rating at once; the players chosen (on its roster) to the Graveyard with it:
  // off every roster, every game of theirs out of the ratings, anywhere.
  app.post('/admin/spaces/:spaceId/delete', async (c) => {
    const who = await siteManager(c);
    const a = await access(c, who);
    const body = await input(c, ['reason', 'deletePlayers']);
    const reason = optionalText(body, 'reason', 300);
    if (!reason) throw invalidInput('reason', 'Say why the Club is deleted (it stays with it in the Graveyard).');
    const raw = body.deletePlayers === undefined ? [] : body.deletePlayers;
    if (!Array.isArray(raw) || raw.length > 500 || !raw.every((x) => typeof x === 'string' && isId(x))) {
      throw invalidInput('deletePlayers', 'deletePlayers is a list of the Club\'s player ids.');
    }
    const ids = [...new Set(raw as string[])];
    if (!(await softDeleteSpace(db(c), a.space.id, a.actor, now(c), reason))) throw raced();
    await audit(c, { type: 'space_deleted', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: true });
    let graveyarded = 0;
    if (ids.length) {
      const t = now(c);
      await db(c).batch(graveyardStatements(db(c), { spaceId: a.space.id, playerIds: ids, reason, actorId: who.user.id, now: t }));
      graveyarded = (await graveyardOfClub(db(c), a.space.id)).length;
      if (graveyarded) await audit(c, { type: 'players_graveyarded', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: true, detail: String(graveyarded) });
    }
    const settled = await settleRatings(db(c), now(c));
    return c.json({ deleted: true, playersGraveyarded: graveyarded, ratingsPending: !settled.done });
  });

  // POST /admin/spaces/:spaceId/purge - 🪦 Delete now: a deleted Club removed for good at once (no way back), its
  // Graveyard players with it when nothing else holds them.
  app.post('/admin/spaces/:spaceId/purge', async (c) => {
    const who = await siteManager(c);
    const a = await access(c, who, { allowDeleted: true });
    await input(c, []);
    if (a.space.deleted_at === null) throw new ApiError(409, 'conflict', 'Delete the Club first: only a Club in the Graveyard can be removed for good.');
    const out = await purgeSpaceNow(db(c), a.space.id, now(c));
    if (out === 'not_deleted') throw raced();
    await audit(c, { type: 'space_purged_now', spaceId: null, actorUserId: who.user.id, viaSiteManager: true, detail: out });
    return c.json({ purged: out });
  });

  // GET /admin/requests?cursor=&limit= - every pending manager request.
  app.get('/admin/requests', async (c) => {
    await siteManager(c);
    const limit = queryInt(c, 'limit', 50, 1, MAX_PAGE);
    const after = decodeCursor(c, 'ns') as [number, string] | null;
    const rows = await adminPendingManagerRequests(db(c), after, limit);
    const last = rows[rows.length - 1];
    return c.json({
      requests: rows.map((r) => ({
        id: r.id,
        kind: 'manager',
        status: 'pending',
        createdAt: r.created_at,
        space: { id: r.space_id, name: r.space_name },
        user: { id: r.user_id, email: r.email, name: r.name, currentRole: r.current_role },
      })),
      cursor: rows.length === limit && last ? encodeCursor([last.created_at, last.id]) : null,
    });
  });

  // GET /admin/managers?q=&cursor=&limit= - every owner and manager, by email.
  app.get('/admin/managers', async (c) => {
    await siteManager(c);
    const q = querySearch(c);
    const limit = queryInt(c, 'limit', 50, 1, MAX_PAGE);
    const after = decodeCursor(c, 'ss') as [string, string] | null;
    const rows = await adminListManagers(db(c), { q, after, limit });
    const last = rows[rows.length - 1];
    return c.json({
      managers: rows.map((m) => ({
        space: { id: m.space_id, name: m.space_name },
        user: { id: m.user_id, email: m.email, name: m.name },
        role: m.role,
        since: m.created_at,
      })),
      cursor: rows.length === limit && last ? encodeCursor([last.email.toLowerCase(), last.space_id]) : null,
    });
  });

  // GET /admin/accounts?q=&cursor=&limit= - accounts by email (never a hash or a token).
  app.get('/admin/accounts', async (c) => {
    await siteManager(c);
    const q = querySearch(c);
    const limit = queryInt(c, 'limit', 50, 1, MAX_PAGE);
    const after = decodeCursor(c, 's') as [string] | null;
    const rows = await adminFindAccounts(db(c), { q, after: after ? after[0] : null, limit });
    const config = h.deps(c).config;
    const last = rows[rows.length - 1];
    // (a super manager now: the ADMIN_EMAILS rule, or named in the database - either with the password-reset proof)
    const superNow = (u: (typeof rows)[number]) => isSiteManager(config, u) || (u.super_source === 'named' && u.email_verified_at !== null && u.disabled_at === null && u.password_reset_at !== null);
    return c.json({
      accounts: rows.map((u) => ({
        userId: u.id,
        email: u.email,
        name: u.name,
        emailVerified: u.email_verified_at !== null,
        disabled: u.disabled_at !== null,
        siteManager: superNow(u),
        superManager: superNow(u),
        createdAt: u.created_at,
        ownedSpaces: u.owned,
        memberships: u.memberships,
        // (🚫 "No new Clubs"; the Clubs it owns that count - what "Disable account" would set ⏳: 2026-12-09)
        noNewClubs: u.no_new_clubs_at !== null,
        countedClubs: u.owned_counted,
      })),
      cursor: rows.length === limit && last ? encodeCursor([last.email.toLowerCase()]) : null,
    });
  });

  // GET /admin/accounts/:userId - one account and its spaces.
  app.get('/admin/accounts/:userId', async (c) => {
    await siteManager(c);
    const id = param(c, 'userId');
    const user = isId(id)
      ? await db(c)
          .prepare('SELECT id, email, name, email_verified_at, disabled_at, password_reset_at, created_at, phone, no_new_clubs_at FROM users WHERE id = ?1')
          .bind(id)
          .first<{
            id: string;
            email: string;
            name: string | null;
            email_verified_at: number | null;
            disabled_at: number | null;
            password_reset_at: number | null;
            created_at: number;
            phone: string | null;
            no_new_clubs_at: number | null;
          }>()
      : null;
    if (!user) throw notFound('account');
    const spaces = await adminUserSpaces(db(c), user.id);
    const d = h.deps(c);
    const isSuper = await isSuperManager(d.db, d.config, user, d.now());
    return c.json({
      account: {
        userId: user.id,
        email: user.email,
        name: user.name,
        emailVerified: user.email_verified_at !== null,
        disabled: user.disabled_at !== null,
        siteManager: isSuper,
        superManager: isSuper,
        createdAt: user.created_at,
        // (the one place besides the person's own GET /me: the site manager's lookup of one account)
        phone: user.phone ?? null,
        noNewClubs: user.no_new_clubs_at !== null,
      },
      spaces: spaces.map((s) => ({ id: s.space_id, name: s.space_name, role: s.role, deletedAt: s.deleted_at })),
      // (the Clubs where their linked player plays without their being a member - "plays in, not a member": 2026-12-09)
      rosterOnly: (await adminUserRosterOnly(db(c), user.id)).map((r) => ({
        id: r.space_id,
        name: r.space_name,
        serial: formatSerial(r.serial),
        playerName: r.player_name,
        active: r.active === 1,
        deletedAt: r.deleted_at,
      })),
    });
  });

  // ---- 🚫 a super manager's brakes on an account (2026-12-09, the signed-in night test: "accounts couldn't be disabled,
  // and nobody alerted the super admin") - super managers only, each audited (no space; target: the account) ----

  /** The account in the path - 404 when there's none. */
  async function adminAccount(c: Ctx): Promise<{ id: string; email: string; disabled_at: number | null }> {
    const id = param(c, 'userId');
    const user = isId(id) ? await db(c).prepare('SELECT id, email, disabled_at FROM users WHERE id = ?1').bind(id).first<{ id: string; email: string; disabled_at: number | null }>() : null;
    if (!user) throw notFound('account');
    return user;
  }

  // POST /admin/accounts/:userId/disable - 🚫 signs them out everywhere (every session ended, their reset links with them),
  // and sign-in - password, passkey, a reset - answers them as a wrong password does (app.ts, passkeys.ts: no way to tell);
  // every Club they own that counts goes ⏳ waiting for approval. Never yourself, never a super manager (ADMIN_EMAILS or
  // named: remove them as one first) - 403 cannot_disable. 200 { userId, disabled: true, clubsWaiting, ratingsPending }.
  app.post('/admin/accounts/:userId/disable', async (c) => {
    const who = await siteManager(c);
    await input(c, []);
    const user = await adminAccount(c);
    const d = h.deps(c);
    if (user.id === who.user.id) throw new ApiError(403, 'cannot_disable', "You can't disable your own account.");
    const named = await d.db.prepare('SELECT 1 AS x FROM super_managers WHERE user_id = ?1').bind(user.id).first();
    if (named || d.config.adminEmails.includes(user.email.toLowerCase())) {
      throw new ApiError(403, 'cannot_disable', "A super manager can't be disabled: remove them as a super manager first.");
    }
    const at = d.now();
    const changed = await setAccountDisabled(d.db, user.id, at, at);
    // (signed out everywhere - whatever it was before: a session made a moment before still goes)
    await deleteUserSessions(d.db, user.id);
    await retirePasswordResets(d.db, user.id, at);
    let waiting = 0;
    if (changed) {
      for (const spaceId of await ownedCountedClubs(d.db, user.id)) {
        if (!(await setRatingsMode(d.db, spaceId, 'pending', at))) continue;
        waiting += 1;
        await audit(c, { type: 'space_ratings_changed', spaceId, actorUserId: who.user.id, viaSiteManager: true, targetUserId: user.id, detail: 'counted->pending' });
      }
      await audit(c, { type: 'account_disabled', spaceId: null, actorUserId: who.user.id, viaSiteManager: true, targetUserId: user.id, detail: String(waiting) });
    }
    const settled = waiting ? await settleRatings(d.db, d.now()) : { done: true };
    return c.json({ userId: user.id, disabled: true, clubsWaiting: waiting, ratingsPending: !settled.done });
  });

  // POST /admin/accounts/:userId/enable - they can sign in again. Their Clubs stay ⏳: each one counts again only when a
  // super manager approves it (POST /admin/spaces/:id/ratings). 200 { userId, disabled: false }.
  app.post('/admin/accounts/:userId/enable', async (c) => {
    const who = await siteManager(c);
    await input(c, []);
    const user = await adminAccount(c);
    if (await setAccountDisabled(db(c), user.id, null, now(c))) {
      await audit(c, { type: 'account_enabled', spaceId: null, actorUserId: who.user.id, viaSiteManager: true, targetUserId: user.id });
    }
    return c.json({ userId: user.id, disabled: false });
  });

  // POST /admin/accounts/:userId/no-new-clubs { on: boolean } - 🚫 "No new Clubs": creating one answers them 403
  // cannot_create_club, whatever else they are (super managers aside). 200 { userId, noNewClubs }.
  app.post('/admin/accounts/:userId/no-new-clubs', async (c) => {
    const who = await siteManager(c);
    const body = await input(c, ['on']);
    if (typeof body.on !== 'boolean') throw invalidInput('on', 'on is true or false.');
    const user = await adminAccount(c);
    if (await setNoNewClubs(db(c), user.id, body.on ? now(c) : null, now(c))) {
      await audit(c, { type: body.on ? 'account_no_new_clubs' : 'account_new_clubs_allowed', spaceId: null, actorUserId: who.user.id, viaSiteManager: true, targetUserId: user.id });
    }
    return c.json({ userId: user.id, noNewClubs: body.on });
  });

  // GET /admin/events?spaceId=&before=&limit=&kind=&actor=&player= - the audit trail, of one space or all (the same
  // filters as a Club's).
  app.get('/admin/events', async (c) => {
    await siteManager(c);
    const spaceId = c.req.query('spaceId');
    if (spaceId !== undefined && spaceId !== '' && !isSpaceId(spaceId)) throw invalidInput('spaceId', 'Not a Club id.');
    return c.json(await eventsPage(c, spaceId ? spaceId : null));
  });

  // Clubs part 2 - players, rosters, sessions, games, the Leaderboard, histories, imports, super managers:
  // src/clubs.ts, docs/clubs-api.md. The same session, Club access, audit and limit helpers.
  registerClubRoutes(app, {
    h,
    signedIn,
    access,
    audit: async (c: Ctx, event: Omit<SpaceEvent, 'ip'>) => {
      await audit(c, event);
      if (event.type === 'space_created' && event.spaceId) notifyClubWaiting(c, event.spaceId);
    },
    input,
    can,
    need,
    viaSiteManager,
    superManager: siteManager,
    newClubRatingsMode,
    // (a Club made by an import's merge keeps the same rules as POST /spaces: ⏳ one waiting at most per account -
    // refused with 409 club_waiting before it's made - and every super manager told of one that waits)
    mayCreateClub: async (c: Ctx, who: Who) => {
      const ok = await mayCreateClub(c, who);
      if (ok) await oneClubWaiting(c, who);
      return ok;
    },
    cannotCreateClub,
    readLimits,
    manageLimits,
    netCheck,
    raced,
    limitReached,
    encodeCursor,
    decodeCursor,
    queryInt,
  });

  function readOps(body: JsonObject): DocOp[] {
    const raw = body.ops;
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_WRITE_OPS) {
      throw invalidInput('ops', `Send 1 to ${MAX_WRITE_OPS} documents at a time.`);
    }
    const seen = new Set<string>();
    return raw.map((op: unknown, i): DocOp => {
      const at = `ops[${i}]`;
      if (op === null || typeof op !== 'object' || Array.isArray(op)) throw invalidInput(at, 'Each op is an object.');
      const o = op as JsonObject;
      for (const k of Object.keys(o)) {
        if (k !== 'key' && k !== 'baseVersion' && k !== 'value' && k !== 'delete') throw invalidInput(`${at}.${k.slice(0, 40)}`, `Unexpected field "${k.slice(0, 40)}".`);
      }
      const problem = docKeyProblem(o.key);
      if (problem) throw invalidInput(`${at}.key`, problem);
      const key = o.key as string;
      if (seen.has(key)) throw invalidInput(`${at}.key`, 'The same key twice in one batch.');
      seen.add(key);
      if (!Number.isSafeInteger(o.baseVersion) || (o.baseVersion as number) < 0) {
        throw invalidInput(`${at}.baseVersion`, 'baseVersion is the version you read (0 for a new document).');
      }
      const baseVersion = o.baseVersion as number;
      if (o.delete !== undefined) {
        if (o.delete !== true || 'value' in o) throw invalidInput(`${at}.delete`, 'A delete op is { key, baseVersion, delete: true }.');
        return { key, baseVersion, text: null, bytes: 0 };
      }
      if (!('value' in o) || o.value === undefined) throw invalidInput(`${at}.value`, 'Give the value (any JSON), or delete: true.');
      let text: string;
      try {
        text = JSON.stringify(o.value);
      } catch {
        throw invalidInput(`${at}.value`, 'This value is not valid JSON.');
      }
      const bytes = utf8Bytes(text);
      if (bytes > MAX_DOC_VALUE_BYTES) {
        throw new ApiError(413, 'payload_too_large', `A value can be at most ${MAX_DOC_VALUE_BYTES} bytes as JSON; split it into parts.`, {
          field: `${at}.value`,
        });
      }
      return { key, baseVersion, text, bytes };
    });
  }
}
