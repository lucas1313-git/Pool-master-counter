// The real Node server over HTTP: a SQLite file, migrations, static pages on the same origin.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { ACCOUNTS_DIR, parseTrustProxy, requestClientIp, startNodeServer, type RunningServer } from '../src/node/server.ts';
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

  it('runs a whole sign-up, refused sign-in, resend, confirm, sign-in, sign-out, forgot, reset, sign-in round over HTTP', async () => {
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

    let r = await call('POST', '/signup', { phone: '+1 555 010 0000', email: 'node@example.com', password: 'rack them up again', name: 'Node' });
    assert.equal(r.status, 201);
    assert.equal(r.json.confirmationSent, true);
    assert.equal(cookie, '', 'sign-up signs nobody in');
    assert.equal((await call('GET', '/me')).status, 401);
    r = await call('POST', '/login', { email: 'node@example.com', password: 'rack them up again' });
    assert.equal(r.status, 403);
    assert.equal(r.json.error, 'email_not_verified');
    assert.equal(cookie, '');
    assert.equal((await call('POST', '/email/resend', { email: 'node@example.com' })).status, 202);
    await new Promise((done) => setTimeout(done, 50)); // the email goes out after the answer

    // In development the email links point at this server. Two links now; the newest is used.
    const outbox = await (await fetch(`${server.url}/api/account/dev/outbox?to=node@example.com`)).json();
    assert.equal(outbox.messages.filter((m: { kind: string }) => m.kind === 'verify-email').length, 2);
    const verifyLink = new URL(outbox.messages[0].link);
    assert.equal(verifyLink.origin, server.url);
    assert.equal(verifyLink.pathname, '/verify-email');
    r = await call('POST', '/email/verify', { token: verifyLink.searchParams.get('token') });
    assert.equal(r.json.user.emailVerified, true);
    assert.equal(cookie, '', 'confirming signs nobody in');
    r = await call('POST', '/login', { email: 'node@example.com', password: 'rack them up again' });
    assert.equal(r.status, 200);
    assert.equal((await call('GET', '/me')).json.user.emailVerified, true);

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

  // Security review 2026-12-06 (DNS rebinding): a page on evil.example points its own name at 127.0.0.1
  // and reads this server as "same origin" - but its requests still say Host: evil.example.
  it('in development, answers only requests addressed to localhost (pages, API, dev outbox)', async () => {
    const port = new URL(server.url).port;
    const raw = (path: string, host: string) =>
      new Promise<number>((resolveStatus, reject) => {
        const req = httpRequest({ host: '127.0.0.1', port, path, headers: { host } }, (res) => {
          res.resume();
          resolveStatus(res.statusCode ?? 0);
        });
        req.on('error', reject);
        req.end();
      });
    for (const host of [`evil.example:${port}`, `localhost.evil.example:${port}`, `127.0.0.1.nip.io:${port}`]) {
      for (const path of ['/api/account/dev/outbox', '/index.html', '/api/account/config']) {
        assert.equal(await raw(path, host), 403, `${host} ${path}`);
      }
    }
    for (const host of [`localhost:${port}`, `127.0.0.1:${port}`]) {
      assert.equal(await raw('/api/account/dev/outbox', host), 200, host);
      assert.equal(await raw('/index.html', host), 200, host);
    }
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
    assert.deepEqual(applyMigrations(db, MIGRATIONS_DIR), ['0001_init.sql', '0002_spaces.sql', '0003_password_reset_proof.sql', '0004_join_now_and_invite_requests.sql', '0005_user_phone.sql', '0006_clubs.sql', '0007_passkeys.sql', '0008_game_starters.sql', '0009_club_guard.sql', '0010_merge_journal.sql', '0011_game_trust.sql', '0012_player_identity.sql', '0013_roster_renames.sql', '0014_admin_brakes.sql', '0015_flag_reviews.sql', '0016_name_skeletons.sql', '0017_club_tables.sql', '0018_night_results.sql', '0019_players_joining.sql', '0020_gambling.sql']);
    assert.deepEqual(applyMigrations(db, MIGRATIONS_DIR), []);
    const tables = db.raw
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()
      .map((r) => r.name);
    assert.deepEqual(tables, [
      'account_data',
      'account_email_prefs',
      'accounts',
      'auth_events',
      'club_flag_mail',
      'club_flag_state',
      'club_player_renames',
      'club_players',
      'club_sessions',
      'club_table_seats',
      'club_tables',
      'counters',
      'd1_migrations',
      'email_verifications',
      'gambling_games',
      'gambling_payments',
      'gambling_players',
      'gambling_settings',
      'game_players',
      'game_void_requests',
      'games',
      'import_games',
      'import_players',
      'imports',
      'night_changes',
      'night_mail',
      'night_results',
      'passkey_challenges',
      'passkeys',
      'password_resets',
      'player_aliases',
      'player_contact_changes',
      'player_graveyard',
      'player_link_requests',
      'player_merges',
      'player_ratings',
      'players',
      'rate_limits',
      'rating_dirty',
      'record_changes',
      'record_disputes',
      'sessions',
      'space_docs',
      'space_events',
      'space_handovers',
      'space_invite_request_pairs',
      'space_invite_requests',
      'space_invites',
      'space_members',
      'space_player_links',
      'space_requests',
      'spaces',
      'super_managers',
      'users',
    ]);
    db.close();
  });
});

describe('Node server safety', () => {
  it('refuses development mode on a network address (its dev outbox gives out reset links)', async () => {
    await assert.rejects(
      startNodeServer({ dbPath: ':memory:', port: 4935, hostname: '0.0.0.0', env: {}, dev: true, printOutbox: false }),
      /only listens on localhost/,
    );
    await assert.rejects(
      startNodeServer({ dbPath: ':memory:', port: 4935, hostname: '0.0.0.0', env: { ENVIRONMENT: 'development' }, dev: false, printOutbox: false }),
      /only listens on localhost/,
    );
  });

  it('believes only the one proxy header it is told to', () => {
    const headers: Record<string, string> = {
      'cf-connecting-ip': '203.0.113.1',
      'x-forwarded-for': '198.51.100.66, 192.0.2.10',
    };
    const header = (name: string) => headers[name];
    assert.equal(requestClientIp(header, '::ffff:10.0.0.2', false), '10.0.0.2');
    assert.equal(requestClientIp(header, '10.0.0.2', 'cloudflare'), '203.0.113.1');
    // Behind a proxy that sets X-Forwarded-For, a client's own CF-Connecting-IP is ignored.
    assert.equal(requestClientIp(header, '10.0.0.2', 'x-forwarded-for'), '192.0.2.10');
    assert.equal(requestClientIp(() => undefined, '10.0.0.2', 'cloudflare'), '10.0.0.2');
    assert.equal(parseTrustProxy(undefined), false);
    assert.equal(parseTrustProxy('cloudflare'), 'cloudflare');
    assert.throws(() => parseTrustProxy('yes'), /cloudflare/);
  });
});
