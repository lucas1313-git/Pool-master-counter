// Smoke test on the real Workers runtime: `wrangler dev` (workerd + miniflare) with a local D1
// database, no Cloudflare login, nothing deployed. Run with `npm run test:workers`.
//
// It applies the migrations with `wrangler d1 migrations apply --local`, starts `wrangler dev` on
// port 4932, walks through sign-up (no session) / sign-in refused until the address is confirmed /
// resend / confirm / sign-in / sign-out / forgot / reset / sign-in / change over HTTP, and
// reads the stored password hash back with `wrangler d1 execute --local` to prove scrypt (N=2^15,
// r=8, p=3) runs inside workerd.
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ACCOUNTS_DIR = fileURLToPath(new URL('../', import.meta.url));
const PORT = 4932; // this project's range is 4900-4949
const INSPECTOR_PORT = 4933;
const BASE = `http://localhost:${PORT}`;
const WRANGLER = join(ACCOUNTS_DIR, 'node_modules', '.bin', 'wrangler');
const persist = mkdtempSync(join(tmpdir(), 'pmc-accounts-d1-'));
const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', NO_COLOR: '1' };

function wrangler(args: string[]): string {
  const result = spawnSync(WRANGLER, args, { cwd: ACCOUNTS_DIR, env, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`wrangler ${args.join(' ')} failed:\n${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

let dev: ChildProcess | null = null;
let devLog = '';

async function waitForServer(): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (dev?.exitCode !== null) throw new Error(`wrangler dev exited early:\n${devLog}`);
    try {
      const r = await fetch(`${BASE}/api/account/config`);
      if (r.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error(`wrangler dev did not start in 60 s:\n${devLog}`);
}

let cookie = '';
async function call(method: string, path: string, body?: unknown, origin: string | null = BASE) {
  const headers: Record<string, string> = {};
  if (origin) headers.origin = origin;
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const init: RequestInit = { method, headers };
  if (body !== undefined) init.body = JSON.stringify(body);
  const started = performance.now();
  const r = await fetch(`${BASE}/api/account${path}`, init);
  const ms = performance.now() - started;
  const setCookies = r.headers.getSetCookie();
  for (const sc of setCookies) {
    const m = /^pmc_session=([^;]*)/.exec(sc);
    if (m) cookie = m[1] ? `pmc_session=${m[1]}` : '';
  }
  const text = await r.text();
  return { status: r.status, json: text ? JSON.parse(text) : null, headers: r.headers, setCookies, ms };
}

async function latestLink(to: string, kind: string): Promise<URL> {
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`${BASE}/api/account/dev/outbox?to=${encodeURIComponent(to)}`);
    const { messages } = (await r.json()) as { messages: Array<{ kind: string; link: string }> };
    const m = messages.find((x) => x.kind === kind);
    if (m) return new URL(m.link);
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`no ${kind} email for ${to}`);
}

function step(name: string): void {
  console.log(`  ok  ${name}`);
}

try {
  console.log(`wrangler ${wrangler(['--version']).trim()} - local D1 in ${persist}`);
  wrangler(['d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', persist]);
  step('migrations applied to the local D1 database');

  dev = spawn(
    WRANGLER,
    [
      'dev',
      '--port', String(PORT),
      '--ip', '127.0.0.1',
      '--inspector-port', String(INSPECTOR_PORT),
      '--persist-to', persist,
      '--show-interactive-dev-session=false',
      '--var', 'ENVIRONMENT:development',
      '--var', 'EMAIL_PROVIDER:log',
      '--var', `APP_ORIGIN:${BASE}`,
    ],
    { cwd: ACCOUNTS_DIR, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  );
  dev.stdout?.on('data', (d: Buffer) => (devLog += d.toString()));
  dev.stderr?.on('data', (d: Buffer) => (devLog += d.toString()));
  await waitForServer();
  step(`wrangler dev is serving on ${BASE}`);

  let r = await call('GET', '/config');
  assert.equal(r.status, 200);
  assert.equal(r.json.minPasswordLength, 10);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  step('GET /config');

  r = await call('POST', '/signup', { email: 'worker@example.com', password: 'break and run tonight', name: 'Worker' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.confirmationSent, true);
  assert.equal(r.setCookies.length, 0);
  step(`POST /signup -> 201 { confirmationSent }, no session cookie (scrypt hash + D1 writes took ${Math.round(r.ms)} ms)`);

  const stored = JSON.parse(
    wrangler(['d1', 'execute', 'DB', '--local', '--persist-to', persist, '--json', '--command', 'SELECT password_hash FROM users']),
  ) as Array<{ results: Array<{ password_hash: string }> }>;
  const hash = stored[0]?.results[0]?.password_hash ?? '';
  assert.match(hash, /^\$scrypt\$ln=15,r=8,p=3\$/);
  assert.ok(!hash.includes('break and run tonight'));
  step(`stored hash in D1 is scrypt: ${hash.slice(0, 26)}...`);

  assert.equal((await call('GET', '/me')).status, 401);
  r = await call('POST', '/login', { email: 'worker@example.com', password: 'break and run tonight' });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, 'email_not_verified');
  assert.equal(r.setCookies.length, 0);
  step('not confirmed yet: GET /me -> 401, the right password -> 403 email_not_verified, no cookie');

  const first = await latestLink('worker@example.com', 'verify-email');
  r = await call('POST', '/email/resend', { email: 'worker@example.com' });
  assert.equal(r.status, 202);
  assert.deepEqual(r.json, { ok: true });
  const unknownResend = await call('POST', '/email/resend', { email: 'nobody@example.com' });
  assert.deepEqual(unknownResend.json, r.json);
  let verify = await latestLink('worker@example.com', 'verify-email');
  for (let i = 0; i < 20 && verify.href === first.href; i++) {
    await new Promise((done) => setTimeout(done, 100));
    verify = await latestLink('worker@example.com', 'verify-email');
  }
  assert.notEqual(verify.href, first.href);
  step('POST /email/resend without a session -> 202 (the same for an unknown address), a new link emailed');

  assert.equal(verify.origin, BASE);
  r = await call('POST', '/email/verify', { token: verify.searchParams.get('token') });
  assert.equal(r.json.user.emailVerified, true);
  assert.equal(r.setCookies.length, 0);
  step('POST /email/verify with the emailed link -> confirmed, still no cookie');

  r = await call('POST', '/login', { email: 'worker@example.com', password: 'break and run tonight' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const sc = r.setCookies.find((c) => c.startsWith('pmc_session='));
  assert.ok(sc && /HttpOnly/.test(sc) && /SameSite=Lax/.test(sc) && /Path=\//.test(sc) && /Max-Age=2592000/.test(sc));
  assert.equal((await call('GET', '/me')).json.user.email, 'worker@example.com');
  step('POST /login once confirmed -> 200 with the session cookie; GET /me with it');

  r = await call('POST', '/logout', undefined, 'https://evil.example');
  assert.equal(r.status, 403);
  assert.equal(r.json.error, 'origin_not_allowed');
  step('a foreign Origin is refused (403 origin_not_allowed)');

  assert.equal((await call('POST', '/logout')).status, 204);
  assert.equal((await call('GET', '/me')).status, 401);
  step('POST /logout, then /me -> 401');

  r = await call('POST', '/login', { email: 'worker@example.com', password: 'not the password!' });
  assert.equal(r.status, 401);
  const unknown = await call('POST', '/login', { email: 'nobody@example.com', password: 'not the password!' });
  assert.deepEqual(unknown.json, r.json);
  step(`wrong password and unknown email answer the same (${Math.round(r.ms)} ms vs ${Math.round(unknown.ms)} ms)`);

  assert.equal((await call('POST', '/password/forgot', { email: 'worker@example.com' })).status, 202);
  const reset = await latestLink('worker@example.com', 'reset-password');
  r = await call('POST', '/password/reset', { token: reset.searchParams.get('token'), password: 'a new rack every night' });
  assert.equal(r.status, 200);
  assert.equal((await call('GET', '/me')).status, 200);
  r = await call('POST', '/password/reset', { token: reset.searchParams.get('token'), password: 'a new rack every night' });
  assert.equal(r.json.error, 'invalid_token');
  step('forgot -> reset signs in; the link works only once');

  cookie = '';
  assert.equal((await call('POST', '/login', { email: 'worker@example.com', password: 'a new rack every night' })).status, 200);
  r = await call('POST', '/password/change', { currentPassword: 'a new rack every night', newPassword: 'cue ball in hand now' });
  assert.equal(r.status, 204);
  step('login with the new password, then change it');

  console.log('Workers smoke test passed.');
} catch (err) {
  console.error('Workers smoke test FAILED:', err);
  if (devLog) console.error('--- wrangler dev output ---\n' + devLog);
  process.exitCode = 1;
} finally {
  if (dev?.pid && dev.exitCode === null) {
    try {
      process.kill(-dev.pid, 'SIGTERM'); // the whole group: wrangler and workerd
    } catch {
      dev.kill('SIGTERM');
    }
  }
  await new Promise((done) => setTimeout(done, 500));
  rmSync(persist, { recursive: true, force: true });
}
