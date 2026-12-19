// Command line: run the accounts API on Node.
//
//   node src/node/cli.ts [--port 4900] [--host 127.0.0.1] [--db .data/accounts.sqlite]
//                        [--static /path/to/repo] [--production] [--trust-proxy cloudflare|x-forwarded-for]
//                        [--admin-emails a@example.com,b@example.com]
//   node src/node/cli.ts migrate [--db .data/accounts.sqlite]
//
// Environment variables: see README.md. Use `node --env-file=.env src/node/cli.ts` to load a file.
import { mkdirSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { ACCOUNTS_DIR, parseTrustProxy, startNodeServer, type TrustProxy } from './server.ts';
import { applyMigrations, MIGRATIONS_DIR, NodeSqliteDatabase } from './sqlite.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: 'string', default: process.env.PORT ?? '4900' },
    host: { type: 'string', default: '127.0.0.1' },
    db: { type: 'string', default: process.env.ACCOUNTS_DB ?? '.data/accounts.sqlite' },
    static: { type: 'string' },
    production: { type: 'boolean', default: false },
    'trust-proxy': { type: 'string' },
    // Site managers of the spaces (shared sessions): sets ADMIN_EMAILS (confirmed, password set once by a reset).
    'admin-emails': { type: 'string' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help) {
  console.log(`Usage:
  node src/node/cli.ts [--port 4900] [--host 127.0.0.1] [--db .data/accounts.sqlite]
                       [--static /path/to/repo] [--production] [--trust-proxy cloudflare|x-forwarded-for]
                       [--admin-emails a@example.com,b@example.com]
  node src/node/cli.ts migrate [--db .data/accounts.sqlite]

  --admin-emails sets ADMIN_EMAILS: the site managers of shared sessions (their email must be confirmed
                 and their password set once with "Forgot password").
  Development mode (the default; --production turns it off) only listens on localhost.`);
  process.exit(0);
}

function dbPath(value: string): string {
  if (value === ':memory:') return value;
  const full = isAbsolute(value) ? value : resolve(ACCOUNTS_DIR, value);
  mkdirSync(dirname(full), { recursive: true });
  return full;
}

if (positionals[0] === 'migrate') {
  const path = dbPath(values.db);
  const db = new NodeSqliteDatabase(path);
  const applied = applyMigrations(db, MIGRATIONS_DIR);
  db.close();
  console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date.');
  console.log(`(${path})`);
} else if (positionals.length > 0) {
  console.error(`Unknown command: ${positionals[0]}`);
  process.exit(2);
} else {
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error(`Bad --port: ${values.port}`);
    process.exit(2);
  }
  let trustProxy: TrustProxy;
  try {
    trustProxy = parseTrustProxy(values['trust-proxy']);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(2);
  }
  const env = { ...process.env };
  if (values['admin-emails'] !== undefined) env.ADMIN_EMAILS = values['admin-emails'];
  let server;
  try {
    server = await startNodeServer({
      env,
      dbPath: dbPath(values.db),
      port,
      hostname: values.host,
      staticDir: values.static ? resolve(values.static) : null,
      dev: !values.production,
      trustProxy,
    });
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
  console.log(`Pool Master Counter accounts API on ${server.url}/api/account (${server.config.dev ? 'development' : 'production'} mode)`);
  if (values.static) console.log(`Serving ${resolve(values.static)} on the same origin: ${server.url}/`);
  console.log(`Email: ${server.email.provider}${server.devOutbox ? ` (dev outbox: ${server.url}/api/account/dev/outbox)` : ''}`);
  console.log(`Site managers (ADMIN_EMAILS): ${server.config.adminEmails.length ? server.config.adminEmails.join(', ') : 'none'}`);
  const stop = () => {
    server.close().then(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
