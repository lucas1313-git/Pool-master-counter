// The real Node server over HTTP: a SQLite file, migrations, static pages on the same origin.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { ACCOUNTS_DIR, startNodeServer, type RunningServer } from '../src/node/server.ts';
import { applyMigrations, MIGRATIONS_DIR, NodeSqliteDatabase } from '../src/node/sqlite.ts';

// Ports 4900-4949 are this project's; 4931 is used only by this test.
const PORT = 4931;
const REPO_ROOT = resolve(ACCOUNTS_DIR, '..');

let server: RunningServer;
let dir: string;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'pmc-accounts-'));
  server = await startNodeServer({
    dbPath: join(dir, 'accounts.sqlite'),
    port: PORT,
    staticDir: REPO_ROOT,
    env: {},
    dev: true,
    printOutbox: false,
  });
});

after(async () => {
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('Node server', () => {
  it('serves the repo pages and the API on one origin', async () => {
    const page = await fetch(`${server.url}/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type') ?? '', /text\/html/);
    await page.body?.cancel();
    const config = await fetch(`${server.url}/api/account/config`);
    assert.equal(config.status, 200);
    assert.equal((await config.json()).minPasswordLength, 10);
  });

  it('resolves /about to about.html like Cloudflare does', async () => {
    const r = await fetch(`${server.url}/about`);
    assert.equal(r.status, 200);
    await r.body?.cancel();
  });

  it('never serves dotfiles, node_modules or the accounts folder (its database)', async () => {
    for (const path of [
      '/.git/HEAD',
      '/accounts/package.json',
      '/accounts/.data/accounts.sqlite',
      '/accounts/src/app.ts',
      '/installer/node_modules/.package-lock.json',
      '/%2e%2e/%2e%2e/etc/passwd',
      '/..%2f..%2fetc%2fpasswd',
    ]) {
      const r = await fetch(`${server.url}${path}`);
      assert.equal(r.status, 404, path);
      await r.body?.cancel();
    }
  });

  it('runs a whole sign-up, verify, sign-out, forgot, reset, sign-in round over HTTP', async () => {
    const origin = server.url;
    let cookie = '';
    const call = async (method: string, path: string, body?: unknown) => {
      const headers: Record<string, string> = { origin };
      if (cookie) headers.cookie = cookie;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const init: RequestInit = { method, headers };
      if (body !== undefined) init.body = JSON.stringify(body);
      const r = await fetch(`${server.url}/api/account${path}`, init);
      for (const sc of r.headers.getSetCookie()) {
        const m = /^pmc_session=([^;]*)/.exec(sc);
        if (m) cookie = m[1] ? `pmc_session=${m[1]}` : '';
        // Development over http://localhost: no Secure flag, everything else on.
        if (m && m[1]) assert.match(sc, /HttpOnly; SameSite=Lax$/);
      }
      const text = await r.text();
      return { status: r.status, json: text ? JSON.parse(text) : null };
    };

    let r = await call('POST', '/signup', { email: 'node@example.com', password: 'rack them up again', name: 'Node' });
    assert.equal(r.status, 201);
    assert.equal((await call('GET', '/me')).json.user.email, 'node@example.com');

    // In development the email links point at this server.
    const outbox = await (await fetch(`${server.url}/api/account/dev/outbox?to=node@example.com`)).json();
    const verifyLink = new URL(outbox.messages[0].link);
    assert.equal(verifyLink.origin, server.url);
    assert.equal(verifyLink.pathname, '/verify-email');
    r = await call('POST', '/email/verify', { token: verifyLink.searchParams.get('token') });
    assert.equal(r.json.user.emailVerified, true);

    assert.equal((await call('POST', '/logout')).status, 204);
    assert.equal((await call('GET', '/me')).status, 401);

    assert.equal((await call('POST', '/password/forgot', { email: 'node@example.com' })).status, 202);
    await new Promise((done) => setTimeout(done, 50)); // the email goes out after the answer
    const mails = await (await fetch(`${server.url}/api/account/dev/outbox?to=node@example.com`)).json();
    const resetLink = new URL(mails.messages[0].link);
    assert.equal(resetLink.pathname, '/reset-password');
    r = await call('POST', '/password/reset', { token: resetLink.searchParams.get('token'), password: 'a brand new phrase' });
    assert.equal(r.status, 200);
    assert.equal((await call('GET', '/me')).status, 200);

    cookie = '';
    assert.equal((await call('POST', '/login', { email: 'node@example.com', password: 'a brand new phrase' })).status, 200);
  });

  it('records the client IP from the socket in the audit log', async () => {
    const row = server.db.raw.prepare("SELECT ip FROM auth_events WHERE type = 'signup'").get() as { ip: string } | undefined;
    assert.equal(row?.ip, '127.0.0.1');
  });
});

describe('migrations on Node', () => {
  it('apply once, record themselves in d1_migrations like wrangler, and are idempotent', () => {
    const path = join(dir, 'migrate.sqlite');
    const db = new NodeSqliteDatabase(path);
    assert.deepEqual(applyMigrations(db, MIGRATIONS_DIR), ['0001_init.sql']);
    assert.deepEqual(applyMigrations(db, MIGRATIONS_DIR), []);
    const tables = db.raw
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()
      .map((r) => r.name);
    assert.deepEqual(tables, [
      'account_data',
      'accounts',
      'auth_events',
      'd1_migrations',
      'email_verifications',
      'password_resets',
      'rate_limits',
      'sessions',
      'users',
    ]);
    db.close();
  });
});
