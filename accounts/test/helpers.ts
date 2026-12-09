// Test harness: the accounts app over an in-memory SQLite database (the Node adapter), a fake
// clock, the dev outbox and a tiny cookie-keeping client per "browser".
import { createAccountsApp, type Deps } from '../src/app.ts';
import { loadConfig, type Config } from '../src/config.ts';
import { OutboxSender } from '../src/email.ts';
import { RATE_LIMITS, type RateLimitBucket, type RateLimitRule } from '../src/rate-limit.ts';
import { createPasswordHasher, type PasswordHasher } from '../src/password.ts';
import type { TurnstileVerifier } from '../src/turnstile.ts';
import { openDatabase, type NodeSqliteDatabase } from '../src/node/sqlite.ts';

/** Cheap scrypt settings so tests run fast; one test uses the real defaults. */
export const FAST_SCRYPT = { logN: 10, r: 8, p: 1 };

export const PROD_ORIGIN = 'https://poolmastercounter.com';
export const GOOD_PASSWORD = 'chalk the cue twice';
export const OTHER_PASSWORD = 'eight ball corner pocket';
/** Sign-up needs a phone number (2026-12-07): stored as "+15550100000". */
export const TEST_PHONE = '+1 (555) 010-0000';

export interface HarnessOptions {
  env?: Record<string, string>;
  dev?: boolean;
  hasher?: PasswordHasher;
  turnstile?: TurnstileVerifier | null;
  /** Base URL requests are sent to (defaults to the production origin). */
  baseUrl?: string;
  /** Rate limits to use instead of some of RATE_LIMITS. */
  rateLimits?: Partial<Record<RateLimitBucket, RateLimitRule>>;
}

export interface Reply {
  status: number;
  json: any;
  headers: Headers;
  setCookies: string[];
}

export class Client {
  private readonly harness: Harness;
  ip: string;
  origin: string | null;
  cookie: string | null = null;
  constructor(harness: Harness, ip: string, origin: string | null) {
    this.harness = harness;
    this.ip = ip;
    this.origin = origin;
  }

  async call(
    method: string,
    path: string,
    body?: unknown,
    extra: { origin?: string | null; headers?: Record<string, string>; rawBody?: string } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = { 'x-test-ip': this.ip, 'user-agent': 'harness/1.0', ...extra.headers };
    const origin = extra.origin === undefined ? this.origin : extra.origin;
    if (origin) headers.origin = origin;
    if (this.cookie) headers.cookie = `pmc_session=${this.cookie}`;
    let payload: string | undefined = extra.rawBody;
    if (body !== undefined) {
      payload = JSON.stringify(body);
      headers['content-type'] = 'application/json';
    }
    const init: RequestInit = { method, headers };
    if (payload !== undefined) init.body = payload;
    const response = await this.harness.app.request(`${this.harness.baseUrl}/api/account${path}`, init);
    const setCookies = response.headers.getSetCookie();
    for (const c of setCookies) {
      const m = /^pmc_session=([^;]*)/.exec(c);
      if (!m) continue;
      this.cookie = /Max-Age=0/i.test(c) || m[1] === '' ? null : (m[1] ?? null);
    }
    const text = await response.text();
    return { status: response.status, json: text ? JSON.parse(text) : null, headers: response.headers, setCookies };
  }

  get(path: string) {
    return this.call('GET', path);
  }
  post(path: string, body?: unknown, extra?: { origin?: string | null; headers?: Record<string, string>; rawBody?: string }) {
    return this.call('POST', path, body, extra);
  }
}

export class Harness {
  readonly db: NodeSqliteDatabase;
  readonly outbox = new OutboxSender({ print: false });
  readonly config: Config;
  readonly hasher: PasswordHasher;
  readonly baseUrl: string;
  readonly app: ReturnType<typeof createAccountsApp>;
  turnstile: TurnstileVerifier | null;
  now = Date.UTC(2026, 11, 6, 12, 0, 0);
  private pending: Promise<unknown>[] = [];
  private clients = 0;

  constructor(options: HarnessOptions = {}) {
    this.db = openDatabase(':memory:');
    // (anyone may create a Club here, and its games count at once, as most tests need - test/roles.test.ts and
    // test/club-guard.test.ts set production's defaults: CLUB_CREATION "admins", NEW_CLUB_RATINGS "approval")
    this.config = loadConfig({ CLUB_CREATION: 'anyone', NEW_CLUB_RATINGS: 'counted', ...(options.env ?? {}) }, { dev: options.dev ?? false });
    this.hasher = options.hasher ?? createPasswordHasher({ params: FAST_SCRYPT, pepper: this.config.passwordPepper });
    this.turnstile = options.turnstile ?? null;
    this.baseUrl = options.baseUrl ?? PROD_ORIGIN;
    const rateLimits = options.rateLimits ? { ...RATE_LIMITS, ...options.rateLimits } : undefined;
    this.app = createAccountsApp(
      (c): Deps => ({
        db: this.db,
        config: this.config,
        email: this.outbox,
        hasher: this.hasher,
        turnstile: this.turnstile,
        now: () => this.now,
        clientIp: c.req.header('x-test-ip') ?? null,
        defer: (task) => {
          this.pending.push(task);
        },
        devOutbox: this.outbox,
        ...(rateLimits ? { rateLimits } : {}),
      }),
    );
  }

  advance(ms: number): void {
    this.now += ms;
  }

  /** Waits for work deferred past the response (emails). */
  async settle(): Promise<void> {
    while (this.pending.length > 0) {
      const tasks = this.pending;
      this.pending = [];
      await Promise.all(tasks);
    }
  }

  client(options: { ip?: string; origin?: string | null } = {}): Client {
    this.clients += 1;
    return new Client(this, options.ip ?? `198.51.100.${this.clients}`, options.origin === undefined ? PROD_ORIGIN : options.origin);
  }

  /** Signs a new user up and returns its client (not signed in: sign-up never signs in) and the user. */
  async signup(email: string, password = GOOD_PASSWORD, name?: string): Promise<{ client: Client; user: any }> {
    const client = this.client();
    const reply = await client.post('/signup', { email, phone: TEST_PHONE, password, ...(name ? { name } : {}) });
    if (reply.status !== 201) throw new Error(`signup failed: ${reply.status} ${JSON.stringify(reply.json)}`);
    if (client.cookie) throw new Error('signup set a session cookie');
    await this.settle();
    return { client, user: reply.json.user };
  }

  /** Confirms an address with the newest confirmation link sent to it (from a browser of its own). */
  async confirm(email: string): Promise<void> {
    const reply = await this.client().post('/email/verify', { token: this.tokenFromEmail(email, 'verify-email') });
    if (reply.status !== 200) throw new Error(`confirming failed: ${reply.status} ${JSON.stringify(reply.json)}`);
  }

  /** Signs a new user up and confirms the address; nobody is signed in. */
  async signupConfirmed(email: string, password = GOOD_PASSWORD, name?: string): Promise<{ user: any }> {
    const { user } = await this.signup(email, password, name);
    await this.confirm(email);
    return { user: { ...user, emailVerified: true } };
  }

  /** Signs a new user up, confirms the address and signs in: the signed-in client and the user. */
  async signedIn(email: string, password = GOOD_PASSWORD, name?: string): Promise<{ client: Client; user: any }> {
    const { user } = await this.signupConfirmed(email, password, name);
    const client = this.client();
    const reply = await client.post('/login', { email, password });
    if (reply.status !== 200 || !client.cookie) throw new Error(`sign-in failed: ${reply.status} ${JSON.stringify(reply.json)}`);
    return { client, user };
  }

  /**
   * Signs a new user up and takes the account over with "Forgot password" (the reset confirms the address
   * and signs in): the signed-in client and the user. Site managers need this step (isSiteManager).
   */
  async signedInWithReset(email: string, password = GOOD_PASSWORD, name?: string): Promise<{ client: Client; user: any }> {
    const { user } = await this.signup(email, 'a sign-up pass phrase', name);
    await this.client().post('/password/forgot', { email });
    await this.settle();
    const client = this.client();
    const reply = await client.post('/password/reset', { token: this.tokenFromEmail(email, 'reset-password'), password });
    if (reply.status !== 200 || !client.cookie) throw new Error(`reset failed: ${reply.status} ${JSON.stringify(reply.json)}`);
    return { client, user: { ...user, emailVerified: true } };
  }

  /** The token inside the newest email of a kind sent to `to`. */
  tokenFromEmail(to: string, kind: 'verify-email' | 'reset-password'): string {
    const message = this.outbox.latest(to, kind);
    if (!message) throw new Error(`no ${kind} email for ${to}`);
    const token = new URL(message.link).searchParams.get('token');
    if (!token) throw new Error('no token in link');
    return token;
  }

  close(): void {
    this.db.close();
  }
}

export function cookieAttributes(setCookie: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of setCookie.split(';').slice(1)) {
    const [k, ...v] = part.trim().split('=');
    if (k) map.set(k.toLowerCase(), v.join('='));
  }
  return map;
}
