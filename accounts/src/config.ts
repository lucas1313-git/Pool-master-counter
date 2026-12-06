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
}

export type EnvVars = Record<string, unknown>;

export const DEFAULT_APP_ORIGIN = 'https://poolmastercounter.com';

function str(env: EnvVars, name: string): string | null {
  const value = env[name];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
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
  };
}

const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/;

export function isAllowedOrigin(config: Config, value: string | undefined | null): boolean {
  if (!value || value === 'null') return false;
  if (config.allowedOrigins.includes(value)) return true;
  return config.dev && LOCAL_ORIGIN.test(value);
}
