// Node only: builds the accounts app over a SQLite file and (optionally) serves a static folder on
// the same origin. The command-line entry is src/node/cli.ts.
import { serve, type HttpBindings, type ServerType } from '@hono/node-server';
import type { Context } from 'hono';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { BASE_PATH, createAccountsApp, type Deps } from '../app.ts';
import { loadConfig, type Config } from '../config.ts';
import { OutboxSender, selectEmailSender, type EmailSender } from '../email.ts';
import { createPasswordHasher, type PasswordHasher } from '../password.ts';
import { cleanup } from '../store.ts';
import { createTurnstileVerifier } from '../turnstile.ts';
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
  /** Take the client IP from CF-Connecting-IP / X-Forwarded-For (only behind a proxy you control). */
  trustProxy?: boolean;
  /** Print dev-outbox emails (with their links) to the console. Default true. */
  printOutbox?: boolean;
}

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

function clientIp(c: Context<{ Bindings: HttpBindings }>, trustProxy: boolean): string | null {
  if (trustProxy) {
    const cf = c.req.header('cf-connecting-ip');
    if (cf) return cf.trim();
    const xff = c.req.header('x-forwarded-for');
    if (xff) {
      // The last entry is the one added by the proxy right in front of us.
      const parts = xff.split(',').map((p) => p.trim()).filter(Boolean);
      const last = parts[parts.length - 1];
      if (last) return unmapIp(last);
    }
  }
  return unmapIp(c.env?.incoming?.socket?.remoteAddress);
}

export function startNodeServer(options: NodeServerOptions): Promise<RunningServer> {
  const env = options.env ?? process.env;
  const config = loadConfig(env, { dev: options.dev ?? true });
  const db = openDatabase(options.dbPath);
  const devOutbox = config.dev ? new OutboxSender({ print: options.printOutbox ?? true }) : null;
  const email = selectEmailSender(env, config, null, devOutbox ?? undefined);
  const hasher: PasswordHasher = createPasswordHasher({ pepper: config.passwordPepper });
  const turnstile = config.turnstileSecret ? createTurnstileVerifier(config.turnstileSecret) : null;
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
    const { pathname } = new URL(request.url);
    if (pathname === BASE_PATH || pathname.startsWith(`${BASE_PATH}/`)) return accounts.fetch(request, bindings);
    if (staticHandler) return staticHandler(request);
    return new Response('Not found', { status: 404 });
  };

  const sweep = setInterval(() => {
    cleanup(db, Date.now()).catch((err: unknown) => console.error('[accounts] cleanup failed:', err));
  }, 60 * 60 * 1000);
  sweep.unref();

  return new Promise((resolveStart, rejectStart) => {
    let server: ServerType;
    const onError = (err: Error) => {
      clearInterval(sweep);
      db.close();
      rejectStart(err);
    };
    server = serve({ fetch, port: options.port, hostname: options.hostname ?? '127.0.0.1' }, (info: AddressInfo) => {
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
