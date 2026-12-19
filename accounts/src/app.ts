// The accounts API (all under /api/account). Runtime-neutral: the Worker entry (src/worker.ts) and
// the Node entry (src/node/server.ts) each give it a `resolve` function that supplies the database,
// email sender, clock, client IP, etc. for a request.
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getCookie } from 'hono/cookie';
import { isAllowedOrigin, isLoopbackHost, type Config } from './config.ts';
import { isWellFormedToken } from './crypto.ts';
import type { SqlDatabase } from './db.ts';
import { rateLimitIpSubject, rateLimitNetworkSubject } from './ip.ts';
import { passwordResetEmail, verificationEmail, type EmailSender, type OutboxSender } from './email.ts';
import { ApiError, emailNotVerified, invalidCredentials, invalidToken, notSignedIn, rateLimited } from './errors.ts';
import type { PasswordHasher } from './password.ts';
import { registerPasskeyRoutes } from './passkeys.ts';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, passwordProblem } from './password-policy.ts';
import { clearRateLimit, hitRateLimit, RATE_LIMITS, type RateLimitBucket, type RateLimitRule } from './rate-limit.ts';
import { bodyLimitFor, joinInvitedSpaces, registerSpaceRoutes } from './spaces.ts';
import { isSuperManager, superManagerSetupNeeded } from './super-managers.ts';
import {
  consumeEmailVerification,
  consumePasswordReset,
  createAccountWithOwner,
  createEmailVerification,
  createPasswordReset,
  createSession,
  deleteSessionByToken,
  deleteUserSessions,
  EmailTakenError,
  findSession,
  findUserByEmail,
  findUserById,
  markEmailVerified,
  markPasswordReset,
  peekPasswordReset,
  publicUser,
  recordEvent,
  retirePasswordResets,
  SESSION_REFRESH_MS,
  SESSION_TTL_MS,
  setPasswordHash,
  setPhone,
  touchSession,
  type AuthEvent,
  type SessionWithUser,
  type UserRow,
} from './store.ts';
import type { TurnstileVerifier } from './turnstile.ts';
import { parseJsonObject, readEmail, readOptionalName, readOptionalString, readPassword, readPhone, type JsonObject } from './validate.ts';

export const COOKIE_NAME = 'pmc_session';
export const BASE_PATH = '/api/account';

/** Everything a request needs from its runtime. */
export interface Deps {
  db: SqlDatabase;
  config: Config;
  email: EmailSender;
  hasher: PasswordHasher;
  /** null when TURNSTILE_SECRET is not set. */
  turnstile: TurnstileVerifier | null;
  now: () => number;
  /** The caller's IP address (CF-Connecting-IP on Workers, the socket on Node), if known. */
  clientIp: string | null;
  /** Runs work after the response (ctx.waitUntil on Workers). Used for sending email. */
  defer: (task: Promise<unknown>) => void;
  /** Overrides for tests. */
  rateLimits?: Record<RateLimitBucket, RateLimitRule>;
  /** The development outbox; when set and config.dev, GET /api/account/dev/outbox lists its messages. */
  devOutbox?: OutboxSender | null;
}

export type DepsResolver = (c: Context) => Deps;

export type AppEnv = { Variables: { deps: Deps; session: SessionWithUser | null | undefined } };
export type Ctx = Context<AppEnv>;

// ---- helpers ---------------------------------------------------------------------------------

function deps(c: Ctx): Deps {
  return c.get('deps');
}

async function body(c: Ctx): Promise<JsonObject> {
  return parseJsonObject(await c.req.text());
}

function userAgent(c: Ctx): string | null {
  const ua = c.req.header('user-agent');
  return ua ? ua.slice(0, 256) : null;
}

function useSecureCookie(c: Ctx): boolean {
  // Secure everywhere except plain http:// in development (Safari drops Secure cookies on http://localhost).
  return !(deps(c).config.dev && new URL(c.req.url).protocol === 'http:');
}

// The API sets no other cookie, so each of these replaces any Set-Cookie already on the answer
// (e.g. a sliding-expiry refresh of the old token before a sign-in or password change replaces it).
function setSessionCookie(c: Ctx, token: string): void {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const secure = useSecureCookie(c) ? '; Secure' : '';
  c.header('Set-Cookie', `${COOKIE_NAME}=${token}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Lax${secure}`);
}

function clearSessionCookie(c: Ctx): void {
  const secure = useSecureCookie(c) ? '; Secure' : '';
  c.header('Set-Cookie', `${COOKIE_NAME}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; HttpOnly; SameSite=Lax${secure}`);
}

function cookieToken(c: Ctx): string | null {
  const value = getCookie(c, COOKIE_NAME);
  return isWellFormedToken(value) ? value : null;
}

/** The signed-in session, or null. Slides the expiry (and re-sends the cookie) at most once an hour. */
async function currentSession(c: Ctx): Promise<SessionWithUser | null> {
  const cached = c.get('session');
  if (cached !== undefined) return cached;
  const d = deps(c);
  const token = cookieToken(c);
  let session: SessionWithUser | null = null;
  if (token) {
    const now = d.now();
    session = await findSession(d.db, token, now);
    if (session && now - session.lastSeenAt >= SESSION_REFRESH_MS) {
      await touchSession(d.db, session.tokenHash, now);
      session = { ...session, lastSeenAt: now, expiresAt: now + SESSION_TTL_MS };
      setSessionCookie(c, token);
    }
  }
  c.set('session', session);
  return session;
}

/**
 * The signed-in session, or a refusal. Only a confirmed address can get a session (sign-in refuses
 * the others), but a session found for an unconfirmed one is refused all the same - and ended.
 */
async function requireSession(c: Ctx): Promise<SessionWithUser> {
  const session = await currentSession(c);
  if (!session) throw notSignedIn();
  if (session.user.email_verified_at === null) {
    const token = cookieToken(c);
    if (token) await deleteSessionByToken(deps(c).db, token);
    clearSessionCookie(c);
    c.set('session', null);
    throw emailNotVerified();
  }
  return session;
}

/**
 * Counts the attempt against each limit in turn, broadest first. The first limit that refuses it
 * stops it, and the limits after that one don't count it: a refused attempt from one IP must not use
 * up an account's per-email allowance (that would let anyone lock the account's owner out).
 */
async function limit(c: Ctx, ...checks: Array<[RateLimitBucket, string]>): Promise<void> {
  const d = deps(c);
  const now = d.now();
  for (const [bucket, subject] of checks) {
    const outcome = await hitRateLimit(d.db, bucket, subject, now, d.rateLimits ?? RATE_LIMITS);
    if (outcome.allowed) continue;
    // Logged once per window, not on every refused request (hammering mustn't fill the audit table).
    if (outcome.firstBlocked) await audit(c, { type: 'rate_limited', detail: bucket });
    throw rateLimited(outcome.retryAfter);
  }
}

/** The caller's IP as per-IP limits count it (an IPv6 address by its /64 network). */
function ipSubject(c: Ctx): string {
  return rateLimitIpSubject(deps(c).clientIp);
}

/**
 * The wider per-network check that goes before a per-IP one: the caller's IPv6 /48 (none for IPv4,
 * which has only the per-IP limit). See rateLimitNetworkSubject in src/ip.ts.
 */
function netCheck(c: Ctx, bucket: RateLimitBucket): Array<[RateLimitBucket, string]> {
  const net = rateLimitNetworkSubject(deps(c).clientIp);
  return net ? [[bucket, net]] : [];
}

/** The caller's IPv6 /48 as the per-network limits count it, or null (IPv4). */
function netSubject(c: Ctx): string | null {
  return rateLimitNetworkSubject(deps(c).clientIp);
}

/** Subject of the per-email-from-one-IP sign-in limit. Emails never contain spaces. */
function emailIpSubject(c: Ctx, email: string): string {
  return `${email.toLowerCase()} ${ipSubject(c)}`;
}

async function audit(c: Ctx, event: AuthEvent): Promise<void> {
  const d = deps(c);
  try {
    await recordEvent(d.db, { ip: d.clientIp, userAgent: userAgent(c), ...event }, d.now());
  } catch (err) {
    // The audit log must never break sign-in.
    console.error('[accounts] audit write failed:', err instanceof Error ? err.message : 'unknown error');
  }
}

async function checkTurnstile(c: Ctx, input: JsonObject): Promise<void> {
  const d = deps(c);
  if (!d.turnstile) return;
  const token = readOptionalString(input, 'turnstileToken', 4096);
  if (!token || !(await d.turnstile(token, d.clientIp))) {
    throw new ApiError(400, 'turnstile_failed', 'Please complete the "I am human" check and try again.', {
      field: 'turnstileToken',
    });
  }
}

function checkPasswordRules(password: string, email: string, field: string): void {
  const problem = passwordProblem(password, { email });
  if (problem) throw new ApiError(400, 'weak_password', problem, { field });
}

function link(c: Ctx, path: string, token: string): string {
  return `${deps(c).config.appOrigin}${path}?token=${token}`;
}

/**
 * Work finished after the response (sending an email; for forgot and resend, the account lookup too),
 * so the answer's timing says nothing about the email provider or about the account existing.
 */
function afterAnswer(c: Ctx, what: string, task: () => Promise<void>): void {
  // (started on the next turn of the event loop, not here: on Node the database answers synchronously, so a
  // lookup started here would still run before the answer goes out - and its timing would be in it)
  deps(c).defer(
    new Promise((ready) => setTimeout(ready, 0))
      .then(task)
      .catch((err: unknown) => {
        console.error(`[accounts] ${what} failed:`, err instanceof Error ? err.message : 'unknown error');
      }),
  );
}

async function sendVerification(c: Ctx, user: UserRow): Promise<void> {
  const d = deps(c);
  const token = await createEmailVerification(d.db, user.id, user.email, d.now());
  const message = verificationEmail(user.email, link(c, '/verify-email', token));
  afterAnswer(c, 'sending email', () => d.email.send(message));
  await audit(c, { type: 'email_verification_sent', userId: user.id, accountId: user.account_id });
}

/** Starts a fresh session (dropping the one this browser had, if any) and sets the cookie. */
async function startSession(c: Ctx, user: UserRow): Promise<void> {
  const d = deps(c);
  const old = cookieToken(c);
  if (old) await deleteSessionByToken(d.db, old);
  const token = await createSession(d.db, user.id, userAgent(c), d.now());
  setSessionCookie(c, token);
}

// ---- the app ---------------------------------------------------------------------------------

export function createAccountsApp(resolve: DepsResolver): Hono<AppEnv> {
  const app = new Hono<AppEnv>().basePath(BASE_PATH);

  // Security headers on every API answer, errors included.
  app.use('*', async (c, next) => {
    await next();
    const h = c.res.headers;
    h.set('Cache-Control', 'no-store');
    h.set('X-Content-Type-Options', 'nosniff');
    h.set('X-Frame-Options', 'DENY');
    h.set('Referrer-Policy', 'no-referrer');
    h.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    h.set('Cross-Origin-Resource-Policy', 'same-origin');
    h.set('Cross-Origin-Opener-Policy', 'same-origin');
    const d = c.get('deps');
    if (d && !d.config.dev) h.set('Strict-Transport-Security', 'max-age=31536000');
  });

  app.use('*', async (c, next) => {
    c.set('deps', resolve(c));
    c.set('session', undefined);
    await next();
  });

  // CSRF: anything that changes state must come from one of our own pages.
  app.use('*', async (c, next) => {
    const method = c.req.method;
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      if (!isAllowedOrigin(deps(c).config, c.req.header('origin'))) {
        throw new ApiError(403, 'origin_not_allowed', 'This request did not come from an allowed page.');
      }
    }
    await next();
  });

  // 16 KB, except a spaces document write (8 MiB) and read (64 KB): see bodyLimitFor() in spaces.ts.
  const bodyLimits = new Map<number, ReturnType<typeof bodyLimit>>();
  app.use('*', (c, next) => {
    const maxSize = bodyLimitFor(c.req.path);
    let check = bodyLimits.get(maxSize);
    if (!check) {
      check = bodyLimit({
        maxSize,
        onError: () => {
          throw new ApiError(413, 'payload_too_large', 'The request is too large.');
        },
      });
      bodyLimits.set(maxSize, check);
    }
    return check(c, next);
  });

  app.onError((err, c) => {
    if (err instanceof ApiError) {
      if (err.retryAfter !== undefined) c.header('Retry-After', String(err.retryAfter));
      return c.json(err.toJSON(), err.status);
    }
    console.error('[accounts] unexpected error:', err instanceof Error ? (err.stack ?? err.message) : 'unknown');
    return c.json({ error: 'server_error', message: 'Something went wrong on our side. Please try again.' }, 500);
  });

  app.notFound((c) => c.json({ error: 'not_found', message: 'There is no such account API endpoint.' }, 404));

  // GET /config - what the pages need to know before showing a form. passkeys: this backend has the 🔑 passkey routes
  // (2026-12-08) - the pages show their passkey buttons only then, so they can go out before the Worker does.
  app.get('/config', (c) => {
    const { config } = deps(c);
    return c.json({
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
      turnstileSiteKey: config.turnstileSecret ? config.turnstileSiteKey : null,
      passkeys: true,
    });
  });

  // POST /signup { email, phone, password, name?, turnstileToken? } - makes the account and emails the
  // confirmation link. Signs nobody in: /login needs the address confirmed first. The page shows, by the
  // button, that the email and phone number are used for game results and invitations (2026-12-07, the
  // owner); the phone is never unique - "already used" would tell who has an account.
  app.post('/signup', async (c) => {
    const d = deps(c);
    const input = await body(c);
    const email = readEmail(input);
    const name = readOptionalName(input);
    const phone = readPhone(input);
    const password = readPassword(input, 'password');
    checkPasswordRules(password, email, 'password');
    await limit(c, ...netCheck(c, 'signupNet'), ['signupIp', ipSubject(c)]);
    await checkTurnstile(c, input);

    if (await findUserByEmail(d.db, email)) throw emailTaken();
    const passwordHash = await d.hasher.hash(password);
    let user: UserRow;
    try {
      user = await createAccountWithOwner(d.db, { email, name, passwordHash, phone, now: d.now() });
    } catch (err) {
      if (err instanceof EmailTakenError) throw emailTaken();
      throw err;
    }
    await audit(c, { type: 'signup', userId: user.id, accountId: user.account_id });
    await sendVerification(c, user);
    return c.json({ user: publicUser(user), confirmationSent: true }, 201);
  });

  // POST /login { email, password } - only for a confirmed address (403 email_not_verified otherwise).
  app.post('/login', async (c) => {
    const d = deps(c);
    const input = await body(c);
    const email = readEmail(input);
    const password = readPassword(input, 'password');
    await limit(c, ...netCheck(c, 'loginNet'), ['loginIp', ipSubject(c)], ['loginEmailIp', emailIpSubject(c, email)], ['loginEmail', email]);

    const user = await findUserByEmail(d.db, email);
    let ok = false;
    if (user && [...password].length <= MAX_PASSWORD_LENGTH) {
      ok = await d.hasher.verify(password, user.password_hash);
    } else {
      await d.hasher.verifyDummy(password); // same work whether or not the email exists
    }
    if (!ok || !user || user.disabled_at !== null) {
      await audit(c, {
        type: 'login_failed',
        userId: user?.id ?? null,
        accountId: user?.account_id ?? null,
        detail: !user ? 'unknown_email' : user.disabled_at !== null ? 'disabled' : 'wrong_password',
      });
      throw invalidCredentials();
    }

    // The right password: this address's counter for this IP starts again.
    await clearRateLimit(d.db, 'loginEmailIp', emailIpSubject(c, email));
    // Said only now, after the password check: whoever learns the address isn't confirmed knows the
    // password. No session (the browser's current one, if any, is left as it is).
    if (user.email_verified_at === null) {
      await audit(c, { type: 'login_failed', userId: user.id, accountId: user.account_id, detail: 'email_not_verified' });
      throw emailNotVerified();
    }
    if (d.hasher.needsRehash(user.password_hash)) {
      await setPasswordHash(d.db, user.id, await d.hasher.hash(password), d.now());
    }
    await startSession(c, user);
    await audit(c, { type: 'login', userId: user.id, accountId: user.account_id });
    // Email invitations to this (confirmed) address become memberships now (spaces.ts joinInvitedSpaces).
    await joinInvitedSpaces(d, user);
    return c.json({ user: publicUser(user) });
  });

  // POST /logout
  app.post('/logout', async (c) => {
    const d = deps(c);
    const token = cookieToken(c);
    if (token) {
      const session = await findSession(d.db, token, d.now());
      await deleteSessionByToken(d.db, token);
      if (session) await audit(c, { type: 'logout', userId: session.user.id, accountId: session.user.account_id });
    }
    clearSessionCookie(c);
    return c.body(null, 204);
  });

  // GET /me - superManager: whether this (confirmed) user is a super manager - the ADMIN_EMAILS address or one named
  // by another super manager, its password set once with "Forgot password" (src/super-managers.ts); siteManager is
  // the same, under the name the pages used first. For that account alone, before its one reset,
  // superManagerSetup / siteManagerSetup: true (/admin then says "Forgot password" once). phone: the person's own
  // (null for an account made before it was asked for) - this is the one answer that has it.
  app.get('/me', async (c) => {
    const session = await requireSession(c);
    const d = deps(c);
    const setup = await superManagerSetupNeeded(d.db, d.config, session.user);
    const isSuper = await isSuperManager(d.db, d.config, session.user, d.now());
    return c.json({
      user: {
        ...publicUser(session.user),
        phone: session.user.phone ?? null,
        superManager: isSuper,
        siteManager: isSuper,
        ...(setup ? { superManagerSetup: true, siteManagerSetup: true } : {}),
      },
    });
  });

  // POST /phone/change { phone } (signed in) - adds or changes the person's own phone number, from the account
  // page, which shows the same notice as sign-up. Answers { user } as /me does. Never logged, never audited
  // with the number (the event says only that it changed).
  app.post('/phone/change', async (c) => {
    const d = deps(c);
    const session = await requireSession(c);
    const input = await body(c);
    for (const key of Object.keys(input)) {
      if (key !== 'phone') throw new ApiError(400, 'invalid_input', `Unexpected field "${key.slice(0, 40)}".`, { field: key.slice(0, 40) });
    }
    const phone = readPhone(input);
    await limit(c, ['phoneUser', session.user.id]);
    const now = d.now();
    await setPhone(d.db, session.user.id, phone, now);
    await audit(c, { type: 'phone_changed', userId: session.user.id, accountId: session.user.account_id });
    const isSuper = await isSuperManager(d.db, d.config, session.user, now);
    return c.json({ user: { ...publicUser(session.user), phone, superManager: isSuper, siteManager: isSuper } });
  });

  // POST /password/forgot { email, turnstileToken? } - always 202, whether or not the account exists.
  app.post('/password/forgot', async (c) => {
    const d = deps(c);
    const input = await body(c);
    const email = readEmail(input);
    await limit(c, ...netCheck(c, 'forgotNet'), ['forgotIp', ipSubject(c)], ['forgotEmail', email]);
    await checkTurnstile(c, input);

    // Looked up and sent after the response, so its timing says nothing about the account existing.
    // An unconfirmed account gets the link too: a reset proves the address (and confirms it).
    afterAnswer(c, 'password reset email', async () => {
      const user = await findUserByEmail(d.db, email);
      if (!user || user.disabled_at !== null) return;
      const token = await createPasswordReset(d.db, user.id, d.now());
      await audit(c, { type: 'password_reset_requested', userId: user.id, accountId: user.account_id });
      await d.email.send(passwordResetEmail(user.email, link(c, '/reset-password', token)));
    });
    return c.json({ ok: true }, 202);
  });

  // POST /password/reset { token, password } - sets the password, signs out everywhere, signs in here.
  app.post('/password/reset', async (c) => {
    const d = deps(c);
    const input = await body(c);
    const token = input.token;
    if (!isWellFormedToken(token)) throw invalidToken();
    const password = readPassword(input, 'password');
    await limit(c, ...netCheck(c, 'tokenNet'), ['tokenIp', ipSubject(c)]);

    const now = d.now();
    const peekUserId = await peekPasswordReset(d.db, token, now);
    const user = peekUserId ? await findUserById(d.db, peekUserId) : null;
    if (!user || user.disabled_at !== null) throw invalidToken();
    checkPasswordRules(password, user.email, 'password'); // before using the link up, so it can be retried
    const passwordHash = await d.hasher.hash(password);
    const usedBy = await consumePasswordReset(d.db, token, d.now());
    if (usedBy !== user.id) throw invalidToken(); // used by a parallel request in the meantime

    const later = d.now();
    await setPasswordHash(d.db, user.id, passwordHash, later);
    await markEmailVerified(d.db, user.id, later); // the emailed link proves the address
    // ...and that whoever chose this password reads the mailbox (what site managers need: isSiteManager).
    await markPasswordReset(d.db, user.id, later);
    await retirePasswordResets(d.db, user.id, later);
    await deleteUserSessions(d.db, user.id);
    await startSession(c, user);
    // The emailed link proves the owner: sign-in counters for the address start again.
    await clearRateLimit(d.db, 'loginEmail', user.email);
    await clearRateLimit(d.db, 'loginEmailIp', emailIpSubject(c, user.email));
    await audit(c, { type: 'password_reset', userId: user.id, accountId: user.account_id });
    const fresh = (await findUserById(d.db, user.id)) ?? user;
    await joinInvitedSpaces(d, fresh); // (signed in, the address proven: as at sign-in)
    return c.json({ user: publicUser(fresh) });
  });

  // POST /password/change { currentPassword, newPassword } (signed in) - signs out every other session
  // and gives this browser a new session token (whoever might have copied the old one is out too).
  app.post('/password/change', async (c) => {
    const d = deps(c);
    const session = await requireSession(c);
    const input = await body(c);
    const currentPassword = readPassword(input, 'currentPassword');
    const newPassword = readPassword(input, 'newPassword');
    const user = session.user;
    checkPasswordRules(newPassword, user.email, 'newPassword');
    await limit(c, ['changeUser', user.id]);

    const ok =
      [...currentPassword].length <= MAX_PASSWORD_LENGTH && (await d.hasher.verify(currentPassword, user.password_hash));
    if (!ok) {
      await audit(c, { type: 'password_change_failed', userId: user.id, accountId: user.account_id });
      throw new ApiError(401, 'invalid_credentials', 'Your current password is not right.', { field: 'currentPassword' });
    }
    const now = d.now();
    await setPasswordHash(d.db, user.id, await d.hasher.hash(newPassword), now);
    await retirePasswordResets(d.db, user.id, now);
    await deleteUserSessions(d.db, user.id);
    await startSession(c, user);
    await audit(c, { type: 'password_changed', userId: user.id, accountId: user.account_id });
    return c.body(null, 204);
  });

  // POST /email/verify { token } - confirms the address the link was sent to. Signs nobody in: someone
  // else may have signed up with this address (and so knows the password); the owner signs in themselves.
  app.post('/email/verify', async (c) => {
    const d = deps(c);
    const input = await body(c);
    const token = input.token;
    if (!isWellFormedToken(token)) throw invalidToken();
    await limit(c, ...netCheck(c, 'tokenNet'), ['tokenIp', ipSubject(c)]);

    const now = d.now();
    const used = await consumeEmailVerification(d.db, token, now);
    const user = used ? await findUserById(d.db, used.userId) : null;
    if (!used || !user || user.disabled_at !== null || user.email.toLowerCase() !== used.email.toLowerCase()) {
      throw invalidToken();
    }
    if (user.email_verified_at === null) {
      await markEmailVerified(d.db, user.id, now);
      // An unconfirmed address never gets a session; should one exist, it doesn't outlive the confirmation.
      await deleteUserSessions(d.db, user.id);
      await audit(c, { type: 'email_verified', userId: user.id, accountId: user.account_id });
    }
    const fresh = (await findUserById(d.db, user.id)) ?? user;
    return c.json({ user: publicUser(fresh) });
  });

  // POST /email/resend { email, turnstileToken? } - the confirmation link again, no session needed (an
  // unconfirmed address can't sign in). Always 202, whether the account exists, is confirmed already or
  // not; a new link goes only to an existing, enabled, unconfirmed account, looked up after the answer.
  app.post('/email/resend', async (c) => {
    const d = deps(c);
    const input = await body(c);
    const email = readEmail(input);
    await limit(c, ...netCheck(c, 'resendNet'), ['resendIp', ipSubject(c)], ['resendEmail', email]);
    await checkTurnstile(c, input);

    afterAnswer(c, 'confirmation email', async () => {
      const user = await findUserByEmail(d.db, email);
      if (!user || user.disabled_at !== null || user.email_verified_at !== null) return;
      const token = await createEmailVerification(d.db, user.id, user.email, d.now());
      await audit(c, { type: 'email_verification_sent', userId: user.id, accountId: user.account_id });
      await d.email.send(verificationEmail(user.email, link(c, '/verify-email', token)));
    });
    return c.json({ ok: true }, 202);
  });

  // GET /dev/outbox - development only: the emails the dev outbox "sent" (newest first).
  app.get('/dev/outbox', (c) => {
    const d = deps(c);
    // Only for a request addressed to this machine by name (DNS rebinding: see isLoopbackHost). (Under
    // wrangler dev this sees the Host its proxy rewrote, so it can't help there - see the review.)
    if (!d.config.dev || !d.devOutbox || !isLoopbackHost(c.req.header('host') ?? new URL(c.req.url).host)) {
      throw new ApiError(404, 'not_found', 'There is no such account API endpoint.');
    }
    const to = c.req.query('to')?.toLowerCase();
    const messages = d.devOutbox.messages
      .filter((m) => !to || m.to === to)
      .slice()
      .reverse()
      .map(({ kind, to: recipient, subject, link: url, text }) => ({ kind, to: recipient, subject, link: url, text }));
    return c.json({ messages });
  });

  // 🔑 Passkeys (2026-12-08, the owner: "yes to passkey"): src/passkeys.ts, docs/passkeys.md. A passkey sign-in
  // ends as POST /login does - startSession, the same audit trail, the per-email counter for this IP cleared.
  registerPasskeyRoutes(app, {
    deps,
    body,
    requireSession,
    limit,
    ipSubject,
    netSubject,
    audit,
    startSession,
    signedInHere: (c, user) => clearRateLimit(deps(c).db, 'loginEmailIp', emailIpSubject(c, user.email)),
    afterAnswer,
  });

  // The spaces (shared sessions) and the site managers' API: src/spaces.ts, docs/sessions-api.md.
  registerSpaceRoutes(app, { deps, body, requireSession, limit, ipSubject, netSubject, afterAnswer });

  return app;
}

function emailTaken(): ApiError {
  return new ApiError(409, 'email_taken', 'An account with this email already exists. Sign in or reset your password.', {
    field: 'email',
  });
}
