// API errors: every failure answers { error, message, field?, retryAfter? }.

export type ErrorCode =
  | 'invalid_input'
  | 'weak_password'
  | 'turnstile_failed'
  | 'email_taken'
  | 'rate_limited'
  | 'invalid_credentials'
  | 'email_not_verified'
  | 'not_signed_in'
  | 'invalid_token'
  | 'origin_not_allowed'
  | 'payload_too_large'
  | 'not_found'
  | 'server_error'
  // spaces (the pages' Clubs) - see docs/sessions-api.md
  | 'forbidden'
  | 'unsupported_media_type'
  | 'conflict'
  | 'already_member'
  | 'not_pending'
  | 'cannot_decide_own_request'
  | 'cannot_create_club'
  | 'owner_must_transfer'
  | 'limit_reached'
  | 'quota_exceeded'
  | 'storage_full'
  | 'busy'
  // the night test's fixes (2026-12-09) - see docs/clubs-api.md: a shared or played player's changes are the owner's
  // (a merge: the owner of every Club involved; never a linked player, short of a super manager); a name kept from
  // being reused; a name merged away, never made again
  | 'owner_only'
  | 'player_linked'
  | 'merged_name'
  | 'name_reserved'
  // 🔤 a name that looks like another player's on the roster ("Zое" next to "Zoe" - src/name-lookalikes.ts, 2026-12-09)
  | 'name_lookalike'
  // 🔐 a player's identity (2026-12-09 - docs/clubs-api.md): a ⏳ Club waiting for approval takes no player of another
  // Club (a played or linked player's email and phone: owner_only, above)
  | 'club_pending_approval'
  // 🚫 the super admin's brakes (2026-12-09): one Club waiting for approval per account; super managers aren't disabled
  | 'club_waiting'
  | 'cannot_disable'
  // 🔔 the end of the evening (2026-12-09): a manager may not turn back on the results emails a player turned off
  // herself; a player with no account can't be emailed by the Club
  | 'player_choice'
  | 'not_linked'
  // 🎱 virtual tables (2026-12-09 - docs/clubs-api.md "Tables"): a player Playing at another table; a board another
  // device scores now (or that ended); the same rack already scored on another device (C1.2)
  | 'player_at_other_table'
  | 'not_scorer'
  | 'duplicate'
  // passkeys - see docs/passkeys.md
  | 'passkey_failed'
  | 'passkey_expired'
  | 'passkey_unknown'
  | 'passkey_unavailable';

export type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 415 | 429 | 500 | 503 | 507;

export class ApiError extends Error {
  readonly status: ErrorStatus;
  readonly code: ErrorCode;
  readonly field: string | undefined;
  readonly retryAfter: number | undefined;
  /** More fields for the answer (e.g. a write's conflicts); never overrides error / message / field. */
  readonly details: Record<string, unknown> | undefined;
  constructor(
    status: ErrorStatus,
    code: ErrorCode,
    message: string,
    extra: { field?: string; retryAfter?: number; details?: Record<string, unknown> } = {},
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = extra.field;
    this.retryAfter = extra.retryAfter;
    this.details = extra.details;
  }
  toJSON(): Record<string, unknown> {
    const body: Record<string, unknown> = { ...this.details, error: this.code, message: this.message };
    if (this.field !== undefined) body.field = this.field;
    if (this.retryAfter !== undefined) body.retryAfter = this.retryAfter;
    return body;
  }
}

export const invalidInput = (field: string, message: string) => new ApiError(400, 'invalid_input', message, { field });
export const invalidCredentials = () =>
  new ApiError(401, 'invalid_credentials', "That email and password don't match an account.");
export const notSignedIn = () => new ApiError(401, 'not_signed_in', 'You are not signed in.');
/** The right password (or a session) for an account whose email address is not confirmed yet. */
export const emailNotVerified = () =>
  new ApiError(403, 'email_not_verified', 'Confirm your email address first - we sent you a link when you signed up.');
export const invalidToken = () =>
  new ApiError(400, 'invalid_token', 'This link is invalid, has expired or was already used. Ask for a new one.', {
    field: 'token',
  });
export const rateLimited = (retryAfter: number) =>
  new ApiError(429, 'rate_limited', 'Too many attempts. Please wait a little and try again.', { retryAfter });

/** A space (or request, invite, member) the caller can't see - the same answer whether it exists or not. Said "Club" -
 * the word on every page since 2026-12-07 ("session" read as a night of play: 2026-12-09, the signed-in night test). */
export const notFound = (what = 'Club') => new ApiError(404, 'not_found', `There is no such ${what}, or you don't have access to it.`);
/** A member of the space whose role doesn't allow this. */
export const forbidden = (message = "Your role in this Club doesn't allow that.") => new ApiError(403, 'forbidden', message);
