// Node only: builds the accounts app over a SQLite file and (optionally) serves a static folder on
// the same origin. The command-line entry is src/node/cli.ts.
import { serve, type HttpBindings, type ServerType } from '@hono/node-server';
import type { Context } from 'hono';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { BASE_PATH, createAccountsApp, type Deps } from '../app.ts';
import { isLoopbackHost, loadConfig, turnstileHostnames, type Config } from '../config.ts';
import { OutboxSender, selectEmailSender, type EmailSender } from '../email.ts';
import { createPasswordHasher, type PasswordHasher } from '../password.ts';
import { noticeClubFlags } from '../club-flags.ts';
import { nightSweep } from '../nights.ts';
import { settleRatings } from '../club-ratings.ts';
import { fillNameSkeletons } from '../name-lookalikes.ts';
import { cleanupSpaces } from '../space-store.ts';
import { cleanup } from '../store.ts';
import { createTurnstileVerifier, SITEVERIFY_TIMEOUT_MS } from '../turnstile.ts';
import { openDatabase, type NodeSqliteDatabase } from './sqlite.ts';
import { createStaticHandler } from './static.ts';

export const ACCOUNTS_DIR = fileURLToPath(new URL('../../', import.meta.url));

export interface NodeServerOptions {
  /** SQLite file (created and migrated if needed), or ':memory:'. */
  dbPath: string;
  port: number;
  hostname?: string;
  /** Folder to serve on the same origin (e.g. the repo root, for the account pages). */
  staticDir?: string | null;
  /** Environment variables (defaults to process.env). */
  env?: Record<string, string | undefined>;
  /** Development mode unless ENVIRONMENT says otherwise. Default true. */
  dev?: boolean;
  /**
   * Where the client IP comes from when this runs behind a proxy (the per-IP rate limits depend on it):
   *   false (default)    the socket's address;
   *   'cloudflare'       the CF-Connecting-IP header - only when every request comes through Cloudflare
   *                      (anyone reaching the server directly could put any address there);
   *   'x-forwarded-for'  the last X-Forwarded-For entry, which the proxy right in front adds.
   * Never both: a client can send either header itself, so only the one the proxy sets is believed.
   */
  trustProxy?: TrustProxy;
  /** Print dev-outbox emails (with their links) to the console. Default true. */
  printOutbox?: boolean;
}

export type TrustProxy = false | 'cloudflare' | 'x-forwarded-for';

export function parseTrustProxy(value: string | boolean | undefined | null): TrustProxy {
  if (value === undefined || value === null || value === false || value === '' || value === 'false') return false;
  if (value === 'cloudflare' || value === 'x-forwarded-for') return value;
  throw new Error(`--trust-proxy must be "cloudflare" or "x-forwarded-for" (got ${JSON.stringify(value)})`);
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export interface RunningServer {
  url: string;
  config: Config;
  db: NodeSqliteDatabase;
  email: EmailSender;
  devOutbox: OutboxSender | null;
  close(): Promise<void>;
}

function unmapIp(ip: string | undefined | null): string | null {
  if (!ip) return null;
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

/** The client IP of a request: the socket's address, or the one header `trustProxy` says the proxy sets. */
export function requestClientIp(
  header: (name: string) => string | undefined,
  socketAddress: string | undefined,
  trustProxy: TrustProxy,
): string | null {
  if (trustProxy === 'cloudflare') {
    const cf = header('cf-connecting-ip')?.trim();
    if (cf) return unmapIp(cf);
  } else if (trustProxy === 'x-forwarded-for') {
    const xff = header('x-forwarded-for');
    if (xff) {
      // The last entry is the one added by the proxy right in front of us; earlier ones are the client's word.
      const parts = xff.split(',').map((p) => p.trim()).filter(Boolean);
      const last = parts[parts.length - 1];
      if (last) return unmapIp(last);
    }
  }
  return unmapIp(socketAddress);
}

function clientIp(c: Context<{ Bindings: HttpBindings }>, trustProxy: TrustProxy): string | null {
  return requestClientIp((name) => c.req.header(name), c.env?.incoming?.socket?.remoteAddress, trustProxy);
}

export function startNodeServer(options: NodeServerOptions): Promise<RunningServer> {
  const env = options.env ?? process.env;
  const config = loadConfig(env, { dev: options.dev ?? true });
  const hostname = options.hostname ?? '127.0.0.1';
  // Development mode hands every email's link (password resets included) to anyone who asks
  // GET /api/account/dev/outbox, and accepts any localhost Origin: never on a network address.
  if (config.dev && !LOOPBACK_HOSTS.has(hostname)) {
    return Promise.reject(
      new Error(
        `Development mode only listens on localhost (got --host ${hostname}): its dev outbox gives out every password-reset link. Use --production (with an email provider) to listen on ${hostname}.`,
      ),
    );
  }
  const db = openDatabase(options.dbPath);
  const devOutbox = config.dev ? new OutboxSender({ print: options.printOutbox ?? true }) : null;
  const email = selectEmailSender(env, config, null, devOutbox ?? undefined);
  const hasher: PasswordHasher = createPasswordHasher({ pepper: config.passwordPepper });
  const turnstile = config.turnstileSecret
    ? createTurnstileVerifier(config.turnstileSecret, globalThis.fetch, SITEVERIFY_TIMEOUT_MS, turnstileHostnames(config))
    : null;
  const trustProxy = options.trustProxy ?? false;

  const accounts = createAccountsApp(
    (c): Deps => ({
      db,
      config,
      email,
      hasher,
      turnstile,
      now: Date.now,
      clientIp: clientIp(c as Context<{ Bindings: HttpBindings }>, trustProxy),
      defer: (task) => {
        task.catch(() => {});
      },
      devOutbox: email === devOutbox ? devOutbox : null,
    }),
  );
  const staticHandler = options.staticDir ? createStaticHandler(options.staticDir, [ACCOUNTS_DIR]) : null;

  const fetch = (request: Request, bindings: unknown): Response | Promise<Response> => {
    // Development mode answers only requests addressed to this machine by name: a page elsewhere can
    // point a name of its own at 127.0.0.1 (DNS rebinding) and read this server as "same origin" - the
    // dev outbox's reset links and every file the static folder serves.
    if (config.dev && !isLoopbackHost(request.headers.get('host'))) {
      return new Response('This development server only answers requests for localhost.', {
        status: 403,
        headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
      });
    }
    const { pathname } = new URL(request.url);
    if (pathname === BASE_PATH || pathname.startsWith(`${BASE_PATH}/`)) return accounts.fetch(request, bindings);
    if (staticHandler) return staticHandler(request);
    return new Response('Not found', { status: 404 });
  };

  const sweep = setInterval(() => {
    const now = Date.now();
    cleanup(db, now)
      .then(() => cleanupSpaces(db, now))
      .then(() => settleRatings(db, now))
      // (🔤 the name skeletons still missing - src/name-lookalikes.ts)
      .then(() => fillNameSkeletons(db))
      // (the 🚩 flags written down; the super managers' email at most once in 20 hours - src/club-flags.ts)
      .then(() => noticeClubFlags(db, config, email, now))
      // (🌙 the nights over closed at their 5 a.m., "Your night at" emails, record digests - src/nights.ts, 2026-12-09)
      .then(() => nightSweep(db, config, email, now))
      .catch((err: unknown) => console.error('[accounts] cleanup failed:', err));
  }, 60 * 60 * 1000);
  sweep.unref();

  return new Promise((resolveStart, rejectStart) => {
    let server: ServerType;
    const onError = (err: Error) => {
      clearInterval(sweep);
      db.close();
      rejectStart(err);
    };
    server = serve({ fetch, port: options.port, hostname }, (info: AddressInfo) => {
      server.off('error', onError);
      const host = info.family === 'IPv6' ? `[${info.address}]` : info.address;
      const url = `http://${host === '127.0.0.1' ? 'localhost' : host}:${info.port}`;
      // In development, email links point at this server unless APP_ORIGIN says otherwise.
      if (config.dev && !env.APP_ORIGIN) config.appOrigin = url;
      resolveStart({
        url,
        config,
        db,
        email,
        devOutbox: email === devOutbox ? devOutbox : null,
        close: () =>
          new Promise<void>((done) => {
            clearInterval(sweep);
            server.close(() => {
              db.close();
              done();
            });
            // Don't wait for idle keep-alive connections.
            (server as { closeAllConnections?: () => void }).closeAllConnections?.();
          }),
      });
    });
    server.once('error', onError);
  });
}
