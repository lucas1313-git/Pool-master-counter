// Settings read from environment variables (Worker vars/secrets, or process.env on Node).
// Every variable is documented in README.md ("Environment variables and secrets").

export interface Config {
  /** Development mode: localhost origins allowed, no Secure flag on http://, log outbox for email. */
  dev: boolean;
  /** Where the web pages live; used to build the links in emails. No trailing slash. */
  appOrigin: string;
  /** Origins allowed to make state-changing requests (CSRF protection). */
  allowedOrigins: string[];
  turnstileSiteKey: string | null;
  turnstileSecret: string | null;
  passwordPepper: string | null;
  emailFrom: string;
  emailFromName: string;
  /**
   * Site managers: accounts whose CONFIRMED email is in ADMIN_EMAILS (comma-separated, any case). They
   * can see and do everything on every space (shared session). Only ever from the environment.
   */
  adminEmails: string[];
  /** Most bytes one space's documents may take (SPACE_QUOTA_BYTES, default 50 MiB). */
  spaceQuotaBytes: number;
  /** Most spaces one user may own, deleted ones awaiting their purge included (SPACES_PER_USER, default 20). */
  maxSpacesPerUser: number;
  /**
   * Who may create a Club (CLUB_CREATION): "admins", the default - the owner or a manager of a Club, or a super
   * manager (2026-12-08, the owner: "admins can admin their clubs, they can also create clubs") - or "anyone"
   * signed in (the tests, a server of one's own).
   */
  clubCreation: 'admins' | 'anyone';
  /**
   * A new Club's games and ratings (NEW_CLUB_RATINGS): "approval", the default - ⏳ they count once a super manager
   * approves the Club (2026-12-09, the owner's protection against made-up Clubs); a super manager's own Clubs count at
   * once - or "counted" from the start (the tests, a server of one's own).
   */
  newClubRatings: 'approval' | 'counted';
  /**
   * Most bytes all spaces together may take (SPACES_TOTAL_BYTES, default 8 GiB): a D1 database stops at
   * 10 GB, and a full database would stop sign-in for everyone too.
   */
  spacesTotalBytes: number;
}

export type EnvVars = Record<string, unknown>;

export const DEFAULT_APP_ORIGIN = 'https://poolmastercounter.com';

function str(env: EnvVars, name: string): string | null {
  const value = env[name];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function positiveInt(env: EnvVars, name: string, fallback: number): number {
  const value = str(env, name);
  if (value === null) return fallback;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0) {
    console.error(`[accounts] ${name} must be a positive whole number; using ${fallback}`);
    return fallback;
  }
  return n;
}

/** ADMIN_EMAILS: trimmed, lower-cased, only things that look like an address. */
export function parseAdminEmails(value: string | null): string[] {
  if (!value) return [];
  return [
    ...new Set(
      value
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter((e) => /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(e)),
    ),
  ];
}

function origin(value: string): string {
  return value.replace(/\/+$/, '');
}

export function loadConfig(env: EnvVars, defaults: { dev?: boolean } = {}): Config {
  const environment = str(env, 'ENVIRONMENT')?.toLowerCase();
  const dev = environment ? environment === 'development' || environment === 'dev' : (defaults.dev ?? false);
  const appOrigin = origin(str(env, 'APP_ORIGIN') ?? DEFAULT_APP_ORIGIN);
  const allowedList = str(env, 'ALLOWED_ORIGINS');
  const allowedOrigins = (allowedList ? allowedList.split(',') : [DEFAULT_APP_ORIGIN])
    .map((o) => origin(o.trim()))
    .filter((o) => o !== '');
  return {
    dev,
    appOrigin,
    allowedOrigins,
    turnstileSiteKey: str(env, 'TURNSTILE_SITE_KEY'),
    turnstileSecret: str(env, 'TURNSTILE_SECRET'),
    passwordPepper: str(env, 'PASSWORD_PEPPER'),
    emailFrom: str(env, 'EMAIL_FROM') ?? 'no-reply@poolmastercounter.com',
    emailFromName: str(env, 'EMAIL_FROM_NAME') ?? 'Pool Master Counter',
    adminEmails: parseAdminEmails(str(env, 'ADMIN_EMAILS')),
    spaceQuotaBytes: positiveInt(env, 'SPACE_QUOTA_BYTES', 50 * 1024 * 1024),
    maxSpacesPerUser: positiveInt(env, 'SPACES_PER_USER', 20),
    clubCreation: str(env, 'CLUB_CREATION') === 'anyone' ? 'anyone' : 'admins',
    newClubRatings: str(env, 'NEW_CLUB_RATINGS') === 'counted' ? 'counted' : 'approval',
    spacesTotalBytes: positiveInt(env, 'SPACES_TOTAL_BYTES', 8 * 1024 * 1024 * 1024),
  };
}

/**
 * The sites a Turnstile check must have been solved on: the hosts of ALLOWED_ORIGINS - none (any) in
 * development, where Cloudflare's test keys answer "example.com".
 */
export function turnstileHostnames(config: Config): string[] {
  if (config.dev) return [];
  const hosts: string[] = [];
  for (const o of config.allowedOrigins) {
    try {
      hosts.push(new URL(o).hostname.toLowerCase());
    } catch {
      // not a URL: no host to allow
    }
  }
  return hosts;
}

const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;

/**
 * A Host header naming this machine. Development servers answer only those: a web page can point a
 * name of its own at 127.0.0.1 (DNS rebinding) and then read this server as "same origin" - the dev
 * outbox's reset links, the repo's files (security review 2026-12-06).
 */
export function isLoopbackHost(host: string | undefined | null): boolean {
  return typeof host === 'string' && LOOPBACK_HOST.test(host.trim());
}

const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/;

export function isAllowedOrigin(config: Config, value: string | undefined | null): boolean {
  if (!value || value === 'null') return false;
  if (config.allowedOrigins.includes(value)) return true;
  return config.dev && LOCAL_ORIGIN.test(value);
}
