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
  | 'server_error';

export type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500;

export class ApiError extends Error {
  readonly status: ErrorStatus;
  readonly code: ErrorCode;
  readonly field: string | undefined;
  readonly retryAfter: number | undefined;
  constructor(status: ErrorStatus, code: ErrorCode, message: string, extra: { field?: string; retryAfter?: number } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = extra.field;
    this.retryAfter = extra.retryAfter;
  }
  toJSON(): Record<string, unknown> {
    const body: Record<string, unknown> = { error: this.code, message: this.message };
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
