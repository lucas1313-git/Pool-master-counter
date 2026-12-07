// Smoke test on the real Workers runtime: `wrangler dev` (workerd + miniflare) with a local D1
// database, no Cloudflare login, nothing deployed. Run with `npm run test:workers`.
//
// It applies the migrations with `wrangler d1 migrations apply --local`, starts `wrangler dev` on
// port 4932, walks through sign-up (no session) / sign-in refused until the address is confirmed /
// resend / confirm / sign-in / sign-out / forgot / reset / sign-in / change over HTTP, and
// reads the stored password hash back with `wrangler d1 execute --local` to prove scrypt (N=2^15,
// r=8, p=3) runs inside workerd. Then a space (shared session) round trip: create, write documents,
// a conflict, a second user joining with the invite code, approval, reading as a player, a 1.4 MB
// document, soft delete and a site manager's restore - every new SQL statement shape on D1.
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
async function call(method: string, path: string, body?: unknown, origin: string | null = BASE, contentType = 'application/json') {
  const headers: Record<string, string> = {};
  if (origin) headers.origin = origin;
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = contentType;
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
      // wrangler.jsonc has a route (poolmastercounter.com/api/account/*): without these, wrangler dev
      // rewrites an Origin naming this server to the route's host, which the Origin check refuses.
      '--local-upstream', `localhost:${PORT}`,
      '--upstream-protocol', 'http',
      '--var', 'ENVIRONMENT:development',
      '--var', 'EMAIL_PROVIDER:log',
      '--var', `APP_ORIGIN:${BASE}`,
      '--var', 'ADMIN_EMAILS:worker@example.com',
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

  // ---- spaces (shared sessions) ----
  r = await call('GET', '/me');
  assert.equal(r.json.user.siteManager, true);
  r = await call('POST', '/spaces', { name: "Tuesday 8-Ball at Joe's 🎱" });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const spaceId: string = r.json.space.id;
  const inviteCode: string = r.json.space.inviteCode;
  assert.match(spaceId, /^[A-Za-z0-9_-]{24}$/);
  assert.equal(r.json.space.role, 'owner');
  step(`POST /spaces -> 201, owner, invite code ${inviteCode.slice(0, 5)}-... (GET /me says siteManager)`);

  const S = `/spaces/${spaceId}`;
  const state = { players: ['Luc', 'Zoë'], scores: [5, 3] };
  r = await call('POST', `${S}/docs/write`, {
    ops: [
      { key: 'poolMasterCounter.state.v2', baseVersion: 0, value: state },
      { key: 'poolMasterCounter.theme.v1', baseVersion: 0, value: 'dark' },
    ],
  });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.seq, 2);
  r = await call('POST', `${S}/docs/write`, { ops: [{ key: 'poolMasterCounter.state.v2', baseVersion: 0, value: {} }] });
  assert.equal(r.status, 409);
  assert.deepEqual(r.json.conflicts[0].value, state);
  r = await call('POST', `${S}/docs/write`, { ops: [{ key: 'x', baseVersion: 0, value: 1 }] }, BASE, 'text/plain');
  assert.equal(r.status, 415);
  step('docs/write -> seq 2; a stale version -> 409 with the current value; text/plain -> 415');

  // Eight write batches at once (the write guard: a batch that loses the race re-reads and retries).
  const parallel = await Promise.all(
    Array.from({ length: 8 }, (_, i) => call('POST', `${S}/docs/write`, { ops: [{ key: `parallel.${i}`, baseVersion: 0, value: i }] })),
  );
  assert.deepEqual(parallel.map((x) => x.status), new Array(8).fill(200), JSON.stringify(parallel.map((x) => x.json)));
  const seqs = parallel.map((x) => x.json.docs[0].seq as number).sort((a, b) => a - b);
  assert.deepEqual(seqs, [3, 4, 5, 6, 7, 8, 9, 10]);
  r = await call('POST', `${S}/docs/write`, {
    ops: Array.from({ length: 8 }, (_, i) => ({ key: `parallel.${i}`, baseVersion: 1, delete: true })),
  });
  assert.equal(r.status, 200);
  step('8 parallel write batches all land with distinct change numbers 3..10; then deleted in one batch');

  // Six creations of the same key at once: exactly one wins, the others are conflicts (no lost update).
  const sameKey = await Promise.all(
    Array.from({ length: 6 }, (_, i) => call('POST', `${S}/docs/write`, { ops: [{ key: 'race.same', baseVersion: 0, value: i }] })),
  );
  assert.deepEqual(sameKey.map((x) => x.status).sort(), [200, 409, 409, 409, 409, 409]);
  const winner = sameKey.find((x) => x.status === 200)!;
  for (const loser of sameKey.filter((x) => x.status === 409)) assert.equal(loser.json.conflicts[0].version, 1);
  r = await call('POST', `${S}/docs/write`, { ops: [{ key: 'race.same', baseVersion: 1, delete: true }] });
  assert.equal(r.status, 200);
  step(`6 parallel creations of one key: one wins (seq ${winner.json.seq}), 5 conflicts`);

  const big = 'b'.repeat(1_400_000);
  r = await call('POST', `${S}/docs/write`, { ops: [{ key: 'poolMasterCounter.big', baseVersion: 0, value: big }] });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  step('a 1.4 MB document written through workerd into D1');

  // D1's JSON nesting limit is 1000 (json_valid in the CHECK): 1000 lands; 1001 is refused up front
  // (400) instead of failing the CHECK three times and answering 503 busy (security review 2026-12-06).
  const nested = (depth: number): unknown => {
    let v: unknown = [];
    for (let i = 1; i < depth; i++) v = [v];
    return v;
  };
  r = await call('POST', `${S}/docs/write`, { ops: [{ key: 'deep.1000', baseVersion: 0, value: nested(1000) }] });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  r = await call('POST', `${S}/docs/write`, { ops: [{ key: 'deep.1001', baseVersion: 0, value: nested(1001) }] });
  assert.equal(r.status, 400, JSON.stringify(r.json));
  assert.equal(r.json.field, 'ops');
  r = await call('POST', `${S}/docs/write`, { ops: [{ key: 'deep.1000', baseVersion: 1, delete: true }] });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  step('a value nested 1000 deep lands in D1; 1001 deep -> 400 before parsing');
  const PRIVATE_KEY = 'private:poolMasterCounter.contacts.v1';
  r = await call('POST', `${S}/docs/write`, { ops: [{ key: PRIVATE_KEY, baseVersion: 0, value: '{"Luc":{"email":"luc@example.com"}}' }] });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.seq, 24);
  r = await call('GET', `${S}/docs/changes?since=23`);
  assert.deepEqual(r.json.docs.map((d: { key: string }) => d.key), [PRIVATE_KEY]);
  step('a managers-only document ("private:" key, seq 24): the owner reads it');
  // (No DNS-rebinding check here: wrangler dev's proxy rewrites Host, the URL and even Origin to the
  // local upstream before the Worker sees them - see docs/security-review-2026-12-06-spaces.md.)

  const ownerCookie = cookie;
  cookie = '';
  r = await call('POST', '/signup', { email: 'player@example.com', password: 'safety break please' });
  assert.equal(r.status, 201);
  const playerLink = await latestLink('player@example.com', 'verify-email');
  assert.equal((await call('POST', '/email/verify', { token: playerLink.searchParams.get('token') })).status, 200);
  assert.equal((await call('POST', '/login', { email: 'player@example.com', password: 'safety break please' })).status, 200);
  assert.equal((await call('GET', S)).status, 404);
  r = await call('POST', '/spaces/join', { inviteCode: inviteCode.toLowerCase() });
  assert.equal(r.status, 202, JSON.stringify(r.json));
  const requestId: string = r.json.request.id;
  const playerCookie = cookie;
  step('a second user: not a member -> 404; asks to join with the invite code -> 202');

  cookie = ownerCookie;
  r = await call('POST', `${S}/requests/${requestId}/approve`, {});
  assert.equal(r.status, 200, JSON.stringify(r.json));
  cookie = playerCookie;
  r = await call('GET', `${S}/docs/changes?since=0`);
  assert.equal(r.status, 200);
  const live = (r.json.docs as Array<{ deleted: boolean; value: unknown }>).filter((d) => !d.deleted);
  assert.equal(r.json.docs.length, 13); // 3 documents + the 10 deleted ones (tombstones)
  assert.equal(live.length, 3);
  assert.deepEqual(live[0]?.value, state);
  assert.equal(live[2]?.value, big);
  // (the managers-only document isn't there - its change number a gap: the cursor ends past it)
  assert.ok(!JSON.stringify(r.json).includes('private:') && !JSON.stringify(r.json).includes('luc@example.com'));
  assert.equal(r.json.next, 24);
  assert.equal(r.json.more, false);
  r = await call('POST', `${S}/docs/get`, { keys: ['poolMasterCounter.theme.v1', 'nope', PRIVATE_KEY] });
  assert.equal(r.json.docs[0].value, 'dark');
  assert.equal(r.json.docs.length, 1);
  assert.deepEqual(r.json.missing, ['nope', PRIVATE_KEY]);
  r = await call('POST', `${S}/docs/write`, { ops: [{ key: 'poolMasterCounter.theme.v1', baseVersion: 1, value: 'light' }] });
  assert.equal(r.status, 403);
  step('approved: the player reads every document but the managers-only one (changes, get: "missing") and may not write (403)');

  cookie = ownerCookie;
  assert.equal((await call('POST', `${S}/members/${(await call('GET', S)).json.space.members[1].userId}/player`, { playerName: 'Pat' })).status, 200);
  assert.equal((await call('POST', `${S}/delete`, {})).status, 200);
  cookie = playerCookie;
  assert.equal((await call('GET', S)).status, 404);
  cookie = ownerCookie;
  r = await call('GET', '/admin/spaces?deleted=only');
  assert.equal(r.json.spaces.length, 1);
  assert.equal((await call('POST', `/admin/spaces/${spaceId}/restore`, {})).status, 200);
  cookie = playerCookie;
  assert.equal((await call('GET', S)).json.space.me.playerName, 'Pat');
  step('roster link; soft delete hides the space; the site manager lists and restores it');

  const logBefore = devLog.length;
  const cron = await fetch(`${BASE}/cdn-cgi/local/scheduled?cron=${encodeURIComponent('17 3 * * *')}`);
  assert.equal(cron.status, 200);
  await new Promise((done) => setTimeout(done, 1500));
  assert.doesNotMatch(devLog.slice(logBefore), /Uncaught|Error|failed/i);
  step('the daily cron (accounts + spaces clean-up) runs on D1 without an error');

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
