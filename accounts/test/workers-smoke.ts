// Smoke test on the real Workers runtime: `wrangler dev` (workerd + miniflare) with a local D1
// database, no Cloudflare login, nothing deployed. Run with `npm run test:workers`.
//
// It applies the migrations with `wrangler d1 migrations apply --local`, starts `wrangler dev` on
// port 4932, walks through sign-up (no session) / sign-in refused until the address is confirmed /
// resend / confirm / sign-in / sign-out / forgot / reset / sign-in / change over HTTP, and
// reads the stored password hash back with `wrangler d1 execute --local` to prove scrypt (N=2^15,
// r=8, p=3) runs inside workerd. Then a space (shared session) round trip: create, write documents,
// a conflict, a second user joining with the invite code (at once), reading as a player, a 1.4 MB
// document, "request an invitation" (the link, adding from it), an email invitation joining by itself, the
// phone number, soft delete and a site manager's restore - every new SQL statement shape on D1. Then Clubs part 2
// (migration 0006): serial numbers, players on rosters (the automatic same-person match), games recorded and one in
// the past, the stored ratings checked against replaying every game with js/lib/rating.js on workerd, the
// Leaderboard, a void, the player's own history, a backup imported as a new Club, super managers named and
// removed, a hand-over accepted, a Club with games deleted. And passkeys (migration 0007, 2026-12-08): added (ES256 and
// RS256, with the software authenticator of test/passkey-helpers.ts), signing in, a replay refused, renamed, removed -
// @simplewebauthn/server bundled by wrangler and running on workerd, DELETE ... RETURNING on D1. And 🎱 virtual tables
// (migration 0017, 2026-12-09): two boards' tables, a player held at one refused at the other, a duplicate rack, a game's
// balls left after it, a take-over, an end.
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SoftAuthenticator } from './passkey-helpers.ts';

const ACCOUNTS_DIR = fileURLToPath(new URL('../', import.meta.url));
const PORT = Number(process.env.WORKERS_SMOKE_PORT) || 4932; // this project's range is 4900-4949 (WORKERS_SMOKE_PORT=<port> for another, the inspector on the next one)
const INSPECTOR_PORT = PORT + 1;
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

  r = await call('POST', '/signup', { phone: '+1 555 010 0000', email: 'worker@example.com', password: 'break and run tonight', name: 'Worker' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.confirmationSent, true);
  assert.equal(r.setCookies.length, 0);
  step(`POST /signup -> 201 { confirmationSent }, no session cookie (scrypt hash + D1 writes took ${Math.round(r.ms)} ms)`);

  const stored = JSON.parse(
    wrangler(['d1', 'execute', 'DB', '--local', '--persist-to', persist, '--json', '--command', 'SELECT password_hash, phone, contact_notice_at FROM users']),
  ) as Array<{ results: Array<{ password_hash: string; phone: string; contact_notice_at: number }> }>;
  const hash = stored[0]?.results[0]?.password_hash ?? '';
  assert.match(hash, /^\$scrypt\$ln=15,r=8,p=3\$/);
  assert.ok(!hash.includes('break and run tonight'));
  assert.equal(stored[0]?.results[0]?.phone, '+15550100000');
  assert.equal(typeof stored[0]?.results[0]?.contact_notice_at, 'number');
  step(`stored hash in D1 is scrypt: ${hash.slice(0, 26)}...; the phone normalised (+15550100000), the notice's time kept`);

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

  assert.equal((await call('GET', '/me')).json.user.phone, '+15550100000');
  r = await call('POST', '/phone/change', { phone: '+44 20 7946 0958' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal((await call('GET', '/me')).json.user.phone, '+442079460958');
  assert.equal((await call('POST', '/phone/change', { phone: 'call me' })).json.field, 'phone');
  step('GET /me has the phone; POST /phone/change saves a new one (a bad one -> 400 under phone)');

  // ---- 🔑 passkeys (migration 0007): @simplewebauthn/server on workerd, the challenges on D1 ----
  const phone = new SoftAuthenticator({ synced: true });
  const securityKey = new SoftAuthenticator({ alg: 'RS256', counter: 7 });
  r = await call('POST', '/passkeys/register/options', { currentPassword: 'not the password!' });
  assert.equal(r.json.error, 'invalid_credentials');
  r = await call('POST', '/passkeys/register/options', { currentPassword: 'cue ball in hand now' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.options.rp.id, 'localhost');
  r = await call('POST', '/passkeys/register/verify', { credential: phone.register(r.json.options, BASE) });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const passkeyId = r.json.passkey.id as string;
  r = await call('POST', '/passkeys/register/options', { currentPassword: 'cue ball in hand now' });
  assert.equal(r.json.options.excludeCredentials.length, 1);
  r = await call('POST', '/passkeys/register/verify', { credential: securityKey.register(r.json.options, BASE), name: 'Key' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal((await latestLink('worker@example.com', 'passkey-added')).pathname, '/account');
  step('🔑 Add a passkey (ES256, then RS256): the password first, checked by @simplewebauthn/server on workerd, kept in D1, the address emailed');

  cookie = '';
  r = await call('POST', '/passkeys/login/options', {});
  assert.equal(r.json.options.rpId, 'localhost');
  const assertion = phone.assert(r.json.options, BASE);
  r = await call('POST', '/passkeys/login/verify', { credential: assertion });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok(cookie);
  assert.equal((await call('GET', '/me')).json.user.email, 'worker@example.com');
  r = await call('POST', '/passkeys/login/verify', { credential: assertion });
  assert.equal(r.json.error, 'passkey_failed');
  r = await call('POST', '/passkeys/login/options', {});
  assert.equal((await call('POST', '/passkeys/login/verify', { credential: securityKey.assert(r.json.options, BASE) })).status, 200);
  r = await call('POST', '/passkeys/login/options', {});
  r = await call('POST', '/passkeys/login/verify', { credential: securityKey.assert(r.json.options, BASE, { counter: 7 }) });
  assert.equal(r.json.error, 'passkey_failed');
  step('🔑 Sign in with a passkey -> a session (/me); the same answer again -> passkey_failed (its challenge used up: DELETE ... RETURNING on D1); RS256; a counter that stays -> refused');

  r = await call('POST', `/passkeys/${passkeyId}/rename`, { name: 'iPhone' });
  assert.equal(r.json.passkey.name, 'iPhone');
  r = await call('GET', '/passkeys');
  assert.deepEqual(r.json.passkeys.map((p: { name: string }) => p.name), ['iPhone', 'Key']);
  assert.ok(r.json.passkeys.every((p: { lastUsedAt: number | null }) => typeof p.lastUsedAt === 'number'));
  assert.equal((await call('POST', `/passkeys/${passkeyId}/delete`, {})).status, 204);
  const signedIn = cookie;
  r = await call('POST', '/passkeys/login/options', {});
  r = await call('POST', '/passkeys/login/verify', { credential: phone.assert(r.json.options, BASE) });
  assert.equal(r.json.error, 'passkey_unknown');
  cookie = signedIn;
  step('🔑 list, rename (RETURNING on D1), remove - the removed passkey is unknown');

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
  r = await call('POST', '/signup', { phone: '+1 555 010 0000', email: 'player@example.com', password: 'safety break please' });
  assert.equal(r.status, 201);
  const playerLink = await latestLink('player@example.com', 'verify-email');
  assert.equal((await call('POST', '/email/verify', { token: playerLink.searchParams.get('token') })).status, 200);
  assert.equal((await call('POST', '/login', { email: 'player@example.com', password: 'safety break please' })).status, 200);
  assert.equal((await call('GET', S)).status, 404);
  r = await call('POST', '/spaces/join', { inviteCode: inviteCode.toLowerCase() });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.role, 'player');
  assert.equal(r.json.space.id, spaceId);
  const playerCookie = cookie;
  step('a second user: not a member -> 404; joins with the invite code -> 200, a player at once');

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
  step('the player reads every document but the managers-only one (changes, get: "missing") and may not write (403)');

  // 🎱 "Ask to be a game starter" on D1 (2026-12-09, migration 0019: space_requests rebuilt with kind 'starter')
  r = await call('POST', `${S}/request-manager`, { kind: 'starter' });
  assert.equal(r.status, 202, JSON.stringify(r.json));
  assert.equal(r.json.request.kind, 'starter');
  const starterAsk: string = r.json.request.id;
  r = await call('GET', S);
  assert.deepEqual(r.json.space.me.requests.map((q: { id: string }) => q.id), [starterAsk]);
  assert.equal(r.json.space.me.onRoster, false);
  cookie = ownerCookie;
  r = await call('POST', `${S}/requests/${starterAsk}/deny`, {});
  assert.equal(r.status, 200, JSON.stringify(r.json));
  cookie = playerCookie;
  r = await call('GET', S);
  assert.equal(r.json.space.role, 'player');
  assert.deepEqual(r.json.space.me.requests, []);
  step('🎱 a game-starter request on D1: asked (202), in the Club\'s "me", denied by the owner - still a player');

  // ---- "request an invitation" and email invitations that join by themselves (2026-12-07) ----
  cookie = ownerCookie;
  r = await call('POST', '/spaces', { name: 'Second table' });
  assert.equal(r.status, 201);
  const second: string = r.json.space.id;
  const secondCode: string = r.json.space.inviteCode;
  r = await call('POST', '/spaces', { name: 'Third table' });
  const third: string = r.json.space.id;
  r = await call('POST', `/spaces/${third}/invites`, { email: 'player@example.com', playerName: 'Pat Invited' });
  assert.equal(r.status, 202, JSON.stringify(r.json));
  cookie = playerCookie;
  r = await call('POST', '/spaces/invite-requests', { managerEmail: 'worker@example.com', playerName: 'Pat Request' });
  assert.equal(r.status, 202, JSON.stringify(r.json));
  const nobodyAsked = await call('POST', '/spaces/invite-requests', { managerEmail: 'nobody@example.com', playerName: 'Pat Request' });
  assert.deepEqual(nobodyAsked.json, r.json);
  // (at most 3 ever from one person to one address: two more, then refused - the pair counter's upsert on D1)
  for (const expected of [202, 202, 429]) {
    assert.equal((await call('POST', '/spaces/invite-requests', { managerEmail: 'nobody@example.com', playerName: 'P' })).status, expected);
  }
  const requestLink = await latestLink('worker@example.com', 'invite-request');
  const requestToken = requestLink.searchParams.get('request');
  assert.match(requestToken ?? '', /^[A-Za-z0-9_-]{43}$/);
  assert.equal(requestLink.pathname, '/manage');
  step('request an invitation -> 202, the same for nobody@; the 4th to one address -> 429; the manager emailed a /manage?request= link');

  cookie = ownerCookie;
  r = await call('POST', '/spaces/invite-requests/view', { token: requestToken });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.request.requesterEmail, 'player@example.com');
  assert.equal(r.json.request.playerName, 'Pat Request');
  assert.deepEqual(r.json.spaces.map((s: { id: string; requesterIsMember: boolean }) => [s.id, s.requesterIsMember]), [[spaceId, true], [second, false], [third, false]]);
  r = await call('POST', '/spaces/invite-requests/accept', { token: requestToken, spaceId: second });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.linked, true);
  assert.equal((await call('POST', '/spaces/invite-requests/accept', { token: requestToken, spaceId: second })).status, 404);
  cookie = playerCookie;
  r = await call('GET', '/spaces');
  const mineNow = new Map((r.json.spaces as Array<{ id: string; playerName: string | null }>).map((s) => [s.id, s.playerName]));
  assert.equal(mineNow.get(second), 'Pat Request');
  assert.equal(mineNow.get(third), 'Pat Invited');
  r = await call('GET', '/spaces/invite-requests');
  assert.deepEqual((r.json.inviteRequests as Array<{ status: string }>).map((x) => x.status).sort(), ['accepted', 'pending', 'pending', 'pending']);
  step('the manager views and adds (one click, linked to the name; the link then dead); an email invitation with a name joined by itself at GET /spaces');

  // ---- a removal sticks (security review 2026-12-07): every new statement shape on D1 ----
  cookie = ownerCookie;
  const members2 = (await call('GET', `/spaces/${second}`)).json.space.members as Array<{ userId: string; email: string }>;
  const playerId = members2.find((m) => m.email === 'player@example.com')!.userId;
  assert.equal((await call('POST', `/spaces/${second}/invites`, { email: 'player@example.com' })).status, 202); // waiting for the player
  assert.equal((await call('POST', `/spaces/${second}/members/${playerId}/role`, { role: 'manager' })).status, 200);
  cookie = playerCookie;
  assert.equal((await call('POST', `/spaces/${second}/invites`, { email: 'friend@example.com', playerName: 'Friend' })).status, 202);
  cookie = ownerCookie;
  assert.equal((await call('POST', `/spaces/${second}/members/${playerId}/role`, { role: 'player' })).status, 200);
  r = await call('GET', `/spaces/${second}`);
  assert.deepEqual((r.json.space.invites as Array<{ playerName: string | null }>).map((i) => i.playerName), [null]); // the former manager's went
  assert.equal((await call('POST', `/spaces/${second}/members/${playerId}/remove`, {})).status, 204);
  assert.deepEqual((await call('GET', `/spaces/${second}`)).json.space.invites, []); // ...and the one waiting for the removed player
  cookie = playerCookie;
  r = await call('GET', '/spaces');
  assert.equal((r.json.spaces as Array<{ id: string }>).some((s) => s.id === second), false);
  r = await call('POST', '/spaces/join', { inviteCode: secondCode });
  assert.equal(r.status, 404, JSON.stringify(r.json));
  step('a removal sticks: a manager made a player -> their invitation revoked; removed -> the one waiting for them revoked, the old code -> 404');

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
  // (B5.2, 2026-12-09: "Pat" wasn't on the roster - a new roster player, linked to the member's account)
  cookie = ownerCookie;
  const patRow = ((await call('GET', `${S}/players`)).json.players as Array<{ name: string; member: boolean; memberRole?: string }>).find((p) => p.name === 'Pat');
  assert.deepEqual([patRow?.member, patRow?.memberRole], [true, 'player']);
  step('roster link (the name onto the roster, linked to the member); soft delete hides the space; the site manager lists and restores it');

  // ---- Clubs part 2 (migration 0006): every new SQL shape on D1 ----
  cookie = ownerCookie;
  r = await call('GET', '/spaces');
  assert.deepEqual((r.json.spaces as Array<{ serial: string }>).map((s) => s.serial).sort(), ['C-000001', 'C-000002', 'C-000003']);
  assert.equal(r.json.superManager, true);
  step('serial numbers: the three Clubs are C-000001..3; GET /spaces says superManager');

  const addP = async (body: Record<string, unknown>) => {
    const res = await call('POST', `${S}/players`, body);
    assert.ok(res.status === 201 || res.status === 200, JSON.stringify(res.json));
    return res.json as { player: { playerId: string }; matched: string };
  };
  // (the player's account has its player since the roster link above - "Pat": the same email and phone are that player)
  const lucAdd = await addP({ name: 'Luc', email: 'player@example.com', phone: '+1 555 010 0000' });
  assert.equal(lucAdd.matched, 'auto');
  const luc = lucAdd.player.playerId;
  const bob = (await addP({ name: 'Bob' })).player.playerId;
  const cora = (await addP({ name: 'Cora' })).player.playerId;
  // the same email AND phone at another Club: the same player, automatically (the json_each / UNION shapes on D1)
  r = await call('POST', `/spaces/${third}/players`, { name: 'Lucky', email: 'PLAYER@example.com', phone: '+15550100000' });
  assert.equal(r.json.matched, 'auto', JSON.stringify(r.json));
  assert.equal(r.json.player.playerId, luc);
  r = await call('POST', `${S}/players/candidates`, { name: 'pat' });
  assert.equal(r.json.candidates[0].playerId, luc);
  step('roster: new players; the same email and phone in another Club -> the same player (auto); candidates');

  // (ten days ago, at a whole minute: a game can be recorded one by one up to 30 days after it was played - and, since
  // 2026-12-09, not before its Club existed: these Clubs began 40 days ago)
  wrangler(['d1', 'execute', 'DB', '--local', '--persist-to', persist, '--command', `UPDATE spaces SET created_at = created_at - ${40 * 86_400_000}`]);
  const t0 = Math.floor((Date.now() - 10 * 86_400_000) / 60_000) * 60_000;
  const day0 = new Date(t0).toISOString().slice(0, 10);
  const tsAt = (min: number) => new Date(t0 + min * 60_000).toISOString();
  r = await call('POST', `${S}/games`, { clientId: 'smoke:1', ts: tsAt(10), gameType: '9ball', unit: 'rack', target: 3, winners: [luc], losers: [bob], day: day0, details: { scores: { [luc]: 3, [bob]: 1 } } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const firstGame = r.json.game.id as string;
  assert.equal(r.json.game.winners[0].delta > 0, true);
  r = await call('POST', `${S}/games`, { clientId: 'smoke:1', ts: tsAt(10), gameType: '9ball', unit: 'rack', target: 3, winners: [luc], losers: [bob] });
  assert.equal(r.status, 200);
  assert.equal(r.json.duplicate, true);
  r = await call('POST', `${S}/games`, { ts: tsAt(20), gameType: '8ball', winners: [bob, cora], losers: [luc], isTeam: false });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  r = await call('POST', `/spaces/${third}/games`, { ts: tsAt(30), gameType: 'straight', unit: 'points', target: 100, winners: [luc], losers: [(await call('POST', `/spaces/${third}/players`, { name: 'Dee' })).json.player.playerId] });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  // a game from before all of them (a device that was offline): everything after it is worked out again
  r = await call('POST', `${S}/games`, { ts: tsAt(1), gameType: '8ball', winners: [bob], losers: [luc] });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  r = await call('GET', '/admin/ratings/check');
  assert.equal(r.json.ok, true, JSON.stringify(r.json));
  assert.equal(r.json.games, 4);
  step('games recorded (a retry answers the stored one), one in the past; the stored ratings = replaying every game with js/lib/rating.js on workerd');

  r = await call('GET', `${S}/leaderboard?games=1`);
  const lucRow = (r.json.players as Array<{ playerId: string; games: number; methodGames: unknown[] }>).find((p) => p.playerId === luc)!;
  assert.equal(lucRow.games, 3);
  assert.equal(lucRow.methodGames.length, 3);
  r = await call('GET', `${S}/sessions`);
  assert.ok((r.json.sessions as Array<{ day: string }>).some((s) => s.day === day0));
  r = await call('POST', `${S}/games/${firstGame}/void`, { reason: 'smoke test' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal((await call('GET', '/admin/ratings/check')).json.ok, true);
  step('the Club Leaderboard (its own games, the methods\' games); sessions by day; a game voided - ratings replayed');

  // (2026-12-09, migration 0011 on D1: a take-back put back and taken back again, ⏳ held games counted and taken back -
  // none waits here, the statements run all the same -, a bulk take-back's dry run, the Activity's words)
  r = await call('POST', `${S}/games/${firstGame}/restore`, {});
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.game.counted, true);
  assert.equal((await call('GET', '/admin/ratings/check')).json.ok, true);
  assert.equal((await call('POST', `${S}/held-games/count`, { gameIds: [firstGame] })).json.counted, 0);
  assert.equal((await call('POST', `${S}/held-games/take-back`, { gameIds: [firstGame] })).json.takenBack, 0);
  r = await call('POST', `${S}/games/void-many`, { recordedBy: (await call('GET', '/me')).json.user.id, dryRun: true });
  assert.equal(r.json.games, 3, JSON.stringify(r.json));
  r = await call('GET', `${S}/events?limit=30`);
  const restored = (r.json.events as Array<{ type: string; info?: { role: string; players: unknown[] } }>).find((e) => e.type === 'game_restored');
  assert.equal(restored?.info?.role, 'owner', JSON.stringify(restored));
  r = await call('POST', `${S}/games/${firstGame}/void`, { reason: 'smoke test again' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal((await call('GET', '/admin/ratings/check')).json.ok, true);
  step('a game put back and taken back again; held games counted / taken back (none); a bulk take-back counted first; the Activity says whose');

  cookie = playerCookie;
  r = await call('GET', '/players/me');
  assert.equal(r.json.player.playerId, luc, JSON.stringify(r.json));
  r = await call('GET', `/players/${luc}/history`);
  assert.equal(r.status, 200);
  assert.equal(r.json.scope, 'all');
  assert.deepEqual([...new Set((r.json.games as Array<{ club: { serial: string } }>).map((g) => g.club.serial))].sort(), ['C-000001', 'C-000003']);
  assert.equal(JSON.stringify(r.json).includes('5550100000'), false);
  step('the player\'s account linked (its roster name, B5.2); their history across both Clubs, no contact details');

  // a local backup imported as a new Club
  cookie = ownerCookie;
  r = await call('POST', '/imports', { label: 'Old phone', timeZone: 'America/Toronto' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const imp = r.json.import.id as string;
  const g = (ts: string, w: string[], l: string[]) => ({ ts, gameType: '8ball', target: 1, unit: 'rack', winnerNames: w, opponentNames: l, result: 'won' });
  r = await call('POST', `/imports/${imp}/batches`, {
    contacts: { Luc: { email: 'player@example.com', phone: '+15550100000' } },
    playerStats: { Luc: { sessions: [{ date: '2026-10-01', games: [g(tsAt(-60 * 24 * 50), ['Luc'], ['Old Ed']), g(tsAt(-60 * 24 * 50 + 30), ['Old Ed'], ['Luc'])] }] } },
    gameHistory: [{ ts: tsAt(-60 * 24 * 49), gameType: '8ball', winnerNames: ['Old Ed'], opponentNames: ['Luc', 'Fay'] }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  r = await call('GET', `/imports/${imp}`);
  const lucImport = (r.json.players as Array<{ key: string; automatic: { playerId: string } | null }>).find((p) => p.key === 'luc')!;
  assert.equal(lucImport.automatic?.playerId, luc);
  assert.equal(r.json.clubs[0].matched, 1);
  r = await call('POST', `/imports/${imp}/merge`, { newClubName: 'From the old phone', players: [{ key: 'luc', playerId: luc }, { key: 'old ed', new: true }, { key: 'fay', new: true }] });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.gamesAdded, 3);
  assert.equal(r.json.serial, 'C-000004');
  const importedClub = r.json.spaceId as string;
  assert.equal((await call('GET', '/admin/ratings/check')).json.ok, true);
  step('a backup staged, suggested (the automatic match), merged into a new Club C-000004 - old games first, ratings replayed');

  // 🚩 the flags on D1 (migration 0015, 2026-12-09): the backup just merged points at whoever uploaded it; ✓ Looked at it
  // hides it (the daily sweep and email run with the cron below)
  r = await call('GET', '/admin/spaces?deleted=none');
  const fromPhone = (r.json.spaces as Array<{ id: string; flags: string[]; flagDetails: Record<string, { count: number; people: unknown[] }> }>).find((s) => s.id === importedClub)!;
  assert.ok(fromPhone.flags.includes('backup_merged'), JSON.stringify(fromPhone));
  assert.equal(fromPhone.flagDetails.backup_merged!.count, 3);
  assert.equal(fromPhone.flagDetails.backup_merged!.people.length, 1);
  // (the nightly sweep on D1: the new flag written down, the super managers told once - the dev outbox prints it -, not
  // twice in a day)
  const cronUrl = `${BASE}/cdn-cgi/local/scheduled?cron=${encodeURIComponent('17 3 * * *')}`;
  let sweptFrom = devLog.length;
  assert.equal((await fetch(cronUrl)).status, 200);
  for (let i = 0; i < 30 && !devLog.slice(sweptFrom).includes('New 🚩 flags'); i++) await new Promise((done) => setTimeout(done, 200));
  assert.match(devLog.slice(sweptFrom), /to=worker@example\.com subject="New 🚩 flags on Pool Master Counter Clubs"/);
  sweptFrom = devLog.length;
  assert.equal((await fetch(cronUrl)).status, 200);
  await new Promise((done) => setTimeout(done, 1500));
  assert.doesNotMatch(devLog.slice(sweptFrom), /New 🚩 flags|Uncaught|Error|failed/i);
  r = await call('POST', `/admin/spaces/${importedClub}/flags/backup_merged/review`, {});
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok(r.json.reviewedFlags.includes('backup_merged') && !r.json.flags.includes('backup_merged'), JSON.stringify(r.json));
  step('🚩 flags on D1: the merged backup points at its uploader; the nightly sweep emails the super manager once; ✓ Looked at it hides it');

  // super managers: named (the same answer for any address), the reset proof first, removed
  r = await call('POST', '/admin/super-managers', { email: 'player@example.com' });
  assert.equal(r.status, 202);
  assert.deepEqual((await call('POST', '/admin/super-managers', { email: 'nobody@example.com' })).json, r.json);
  r = await call('GET', '/admin/super-managers');
  const named = (r.json.superManagers as Array<{ email: string; source: string; active: boolean; userId: string }>).find((x) => x.email === 'player@example.com')!;
  assert.equal(named.source, 'named');
  assert.equal(named.active, false);
  assert.equal((r.json.superManagers as Array<{ source: string }>).some((x) => x.source === 'env'), true);
  cookie = playerCookie;
  assert.equal((await call('GET', '/me')).json.user.superManagerSetup, true);
  assert.equal((await call('GET', '/admin/super-managers')).status, 403);
  cookie = ownerCookie;
  assert.equal((await call('POST', `/admin/super-managers/${named.userId}/remove`, {})).status, 200);
  step('super managers on D1: the ADMIN_EMAILS row, one named (rights waiting for its reset), removed');

  // a hand-over waits for the new owner; deleting a Club with games: they stop counting at once
  assert.equal((await call('POST', `/spaces/${third}/transfer`, { userId: playerId })).status, 202);
  cookie = playerCookie;
  assert.equal((await call('GET', '/spaces/handovers')).json.handovers.length, 1);
  r = await call('POST', `/spaces/${third}/transfer/accept`, {});
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.space.role, 'owner');
  cookie = ownerCookie;
  assert.equal((await call('POST', `/spaces/${importedClub}/delete`, {})).status, 200);
  r = await call('POST', '/admin/ratings/settle', {});
  assert.equal(r.json.done, true);
  r = await call('GET', '/admin/ratings/check');
  assert.equal(r.json.ok, true, JSON.stringify(r.json));
  assert.equal(r.json.games, 3);
  step('a hand-over offered and accepted; the imported Club deleted - its games stop counting, ratings replayed');

  // 🔀 a merge and its ↺ un-merge (2026-12-09: the journal's json_group_array, UPDATE ... FROM two json_each, the
  // aliases' recursive chain, the guards' NOT NULL trick - on D1)
  const sam = (await addP({ name: 'Sam Smoke' })).player.playerId;
  const raf = (await addP({ name: 'Raf Smoke' })).player.playerId;
  assert.equal((await call('POST', `${S}/games`, { ts: tsAt(40), gameType: '8ball', winners: [sam], losers: [luc] })).status, 201);
  assert.equal((await call('POST', `${S}/games`, { ts: tsAt(50), gameType: '8ball', winners: [raf], losers: [bob] })).status, 201);
  r = await call('POST', '/players/merge', { fromPlayerId: sam, intoPlayerId: raf });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const mergeId = r.json.mergeId as string;
  assert.equal((await call('GET', '/admin/ratings/check')).json.ok, true);
  r = await call('GET', `${S}/players`);
  assert.deepEqual((r.json.aliases as Array<{ name: string; intoPlayerId: string }>).map((a) => [a.name, a.intoPlayerId]), [['Sam Smoke', raf]]);
  assert.equal((r.json.players as Array<{ playerId: string; mergedFrom: unknown[] }>).find((p) => p.playerId === raf)!.mergedFrom.length, 1);
  r = await call('GET', `${S}/events`);
  assert.equal((r.json.events as Array<{ type: string; info?: { fromName: string } }>).find((e) => e.type === 'players_merged')?.info?.fromName, 'Sam Smoke');
  r = await call('POST', `/players/merge/${mergeId}/undo`, {});
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal((await call('POST', `/players/merge/${mergeId}/undo`, {})).status, 409);
  assert.equal((await call('GET', '/admin/ratings/check')).json.ok, true);
  assert.deepEqual((await call('GET', `${S}/players`)).json.aliases, []);
  step('🔀 two players merged (journal, alias, "merged from", the Activity line) and ↺ un-merged - ratings replayed both times');

  // 🔐 a player's identity (migration 0012, 2026-12-09): a new email waits for its link; a player of another Club joins
  // a roster once that Club's owner accepts - their games there uncounted until then (the trigger), recounted after
  const hal = (await addP({ name: 'Hal', email: 'hal@example.com', phone: '+1 555 010 5151' })).player.playerId;
  r = await call('POST', `${S}/players/${hal}/update`, { email: 'hal.new@example.com' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.emailPending.to, 'h***@example.com');
  assert.equal(r.json.player.contact.email, 'hal@example.com', 'not before its link');
  const halLink = await latestLink('hal.new@example.com', 'player-email-confirm');
  assert.equal((await call('POST', '/players/email/confirm', { token: halLink.searchParams.get('token') })).status, 200);
  r = await call('GET', `${S}/players`);
  assert.equal((r.json.players as Array<{ playerId: string; contact: { email: string } }>).find((p) => p.playerId === hal)?.contact.email, 'hal.new@example.com');
  r = await call('GET', `${S}/events`);
  const contactEv = (r.json.events as Array<{ type: string; info?: { field?: string; from: string; to: string; state: string } }>).find((e) => e.type === 'club_player_updated' && e.info?.field === 'email');
  assert.deepEqual([contactEv?.info?.from, contactEv?.info?.to, contactEv?.info?.state], ['h***@example.com', 'h***@example.com', 'confirmed']);
  const gamesBefore = (await call('GET', '/admin/ratings/check')).json.games as number;
  cookie = playerCookie; // (the owner of the third Club now, not a super manager)
  r = await call('POST', `/spaces/${third}/players`, { name: 'Hal', email: 'hal.new@example.com', phone: '+15550105151' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([r.json.matched, r.json.pending, r.json.player.rating], ['auto', true, null]);
  const dee = ((await call('GET', `/spaces/${third}/players`)).json.players as Array<{ playerId: string; name: string }>).find((p) => p.name === 'Dee')!.playerId;
  r = await call('POST', `/spaces/${third}/games`, { ts: tsAt(40), gameType: '8ball', winners: [hal], losers: [dee] });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.game.counted, false, 'Hal waits for approval: the game is stored uncounted');
  cookie = ownerCookie;
  r = await call('GET', '/players/requests');
  assert.deepEqual((r.json.rosterRequests as Array<{ as: string; playerName: string }>).map((q) => [q.as, q.playerName]), [['owner', 'Hal']]);
  r = await call('POST', `/players/${hal}/roster-requests/${third}/accept`, {});
  assert.equal(r.status, 200, JSON.stringify(r.json));
  r = await call('GET', '/admin/ratings/check');
  assert.equal(r.json.ok, true, JSON.stringify(r.json));
  assert.equal(r.json.games, gamesBefore + 1, 'counted once accepted');
  step('🔐 a new email confirmed from its link (masked in the Activity); a player of another Club waits for its owner - the game uncounted, then counted');

  // (🎱 2026-12-09, migration 0017 on D1: two boards get Table 1 and Table 2 - the lowest number free -, a player Playing
  // at one is refused at the other (seats and a game), the same rack from another device is a duplicate, a game's balls
  // left follow it, a take-over, an end - the Activity's line)
  r = await call('POST', `${S}/tables`, { device: 'smokeDeviceA1', timeZone: 'America/Toronto', kind: 'tablet' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const tableA = r.json.table as { id: string; number: number };
  r = await call('POST', `${S}/tables`, { device: 'smokeDeviceB2', timeZone: 'America/Toronto' });
  assert.deepEqual([r.status, r.json.table.number, tableA.number], [201, 2, 1], JSON.stringify(r.json));
  const tableB = r.json.table as { id: string };
  assert.equal((await call('POST', `${S}/tables/${tableA.id}/seats`, { device: 'smokeDeviceA1', playerIds: [luc, bob] })).status, 200);
  r = await call('POST', `${S}/tables/${tableB.id}/seats`, { device: 'smokeDeviceB2', playerIds: [luc, cora] });
  assert.deepEqual([r.status, r.json.error, r.json.players?.[0]?.table?.number], [409, 'player_at_other_table', 1], JSON.stringify(r.json));
  assert.equal((await call('POST', `${S}/tables/${tableB.id}/seats`, { device: 'smokeDeviceB2', playerIds: [cora] })).status, 200);
  // (played after the seats were taken: a claim counts as of the game's time - a few seconds ahead is fine)
  const nowTs = new Date(Date.now() + 3000).toISOString();
  r = await call('POST', `${S}/games`, { clientId: 'smokeDeviceB2:x', ts: nowTs, gameType: '8ball', winners: [cora], losers: [luc], tableId: tableB.id });
  assert.deepEqual([r.status, r.json.error], [409, 'player_at_other_table'], JSON.stringify(r.json));
  r = await call('POST', `${S}/games`, { clientId: 'smokeDeviceA1:1', ts: nowTs, gameType: '9ball', winners: [luc], losers: [bob], tableId: tableA.id, raceId: 'smoke-race', rackNo: 1 });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const rackGame = r.json.game.id as string;
  assert.equal(r.json.game.tableId, tableA.id);
  r = await call('POST', `${S}/games`, { clientId: 'smokeDeviceB2:1', ts: new Date(Date.parse(nowTs) + 20_000).toISOString(), gameType: '9ball', winners: [luc], losers: [bob], raceId: 'smoke-race', rackNo: 1 });
  assert.deepEqual([r.status, r.json.error, r.json.gameId], [409, 'duplicate', rackGame], JSON.stringify(r.json));
  r = await call('POST', `${S}/games/${rackGame}/update`, { ballsLeftOnTable: 4, skunk: false });
  assert.deepEqual([r.status, r.json.game.ballsLeftOnTable], [200, 4], JSON.stringify(r.json));
  r = await call('POST', `${S}/tables/${tableA.id}/take-over`, { device: 'smokeDeviceB2' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  r = await call('POST', `${S}/tables/${tableA.id}/seats`, { device: 'smokeDeviceA1', playerIds: [luc, bob] });
  assert.deepEqual([r.status, r.json.error], [409, 'not_scorer'], JSON.stringify(r.json));
  r = await call('GET', `${S}/tables`);
  assert.deepEqual((r.json.tables as Array<{ number: number; players: Array<{ playerId: string }> }>).map((t) => [t.number, t.players.map((p) => p.playerId).sort().join()]), [[1, [luc, bob].sort().join()]], JSON.stringify(r.json));
  assert.equal((await call('POST', `${S}/tables/${tableA.id}/end`, { device: 'smokeDeviceB2' })).json.table.endReason, 'night');
  r = await call('GET', `${S}/events?kind=tables`);
  assert.equal((r.json.events as Array<{ type: string; info?: { tableNumber: number } }>)[0]?.info?.tableNumber, 1, JSON.stringify(r.json));
  assert.equal((await call('GET', '/admin/ratings/check')).json.ok, true);
  step('🎱 tables on D1: Table 1 and 2, a player held at one refused at the other, a duplicate rack, balls left after, a take-over, an end');

  // 🌙 the end of the evening (migration 0018, 2026-12-09): a winner changed (the corrected copy, then the take-back), the
  // night closed and its results emailed (the upserts with RETURNING, json_each with GROUP BY), "Changes to my record"
  // with 🚩 This is wrong, my nights, my 🔔 report; then the hourly cron closes the nights left open at their 5 a.m.
  cookie = ownerCookie;
  r = await call('POST', `${S}/games`, { ts: tsAt(70), gameType: '8ball', winners: [luc], losers: [bob], day: day0 });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const nightGame = r.json.game as { id: string; sessionId: string };
  r = await call('POST', `${S}/games/${nightGame.id}/change-winner`, { reason: 'smoke', winners: [bob], losers: [luc] });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.game.correctedFrom, nightGame.id);
  assert.equal((await call('GET', '/admin/ratings/check')).json.ok, true);
  r = await call('POST', `${S}/sessions/${nightGame.sessionId}/update`, { endedAt: Date.now() });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  r = await call('GET', `${S}/sessions/${nightGame.sessionId}/night`);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok((r.json.players as Array<{ playerId: string }>).some((p) => p.playerId === bob), JSON.stringify(r.json));
  r = await call('POST', `${S}/sessions/${nightGame.sessionId}/email`, { copyToMe: true });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal((await call('POST', `${S}/sessions/${nightGame.sessionId}/email`, {})).status, 429);
  cookie = playerCookie;
  r = await call('GET', '/players/me/changes');
  const edited = (r.json.changes as Array<{ id: number; kind: string }>).find((x) => x.kind === 'edited');
  assert.ok(edited, JSON.stringify(r.json));
  assert.equal((await call('POST', `/players/me/changes/${edited.id}/dispute`, {})).status, 200);
  assert.equal((await call('POST', '/players/me/changes/seen', {})).json.ok, true);
  r = await call('GET', '/players/me/nights');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok(r.json.nights.length === 1 && r.json.nights[0].games >= 1, JSON.stringify(r.json));
  assert.equal((await call('GET', '/players/me/notices')).json.unseenChanges, 0);
  assert.equal((await call('POST', `/players/me/clubs/${spaceId}/report`, { on: false })).status, 200);
  cookie = ownerCookie;
  r = await call('GET', '/admin/spaces?deleted=none&limit=100');
  assert.ok((r.json.spaces as Array<{ id: string; flags: string[] }>).find((s) => s.id === spaceId)!.flags.includes('player_disputes'), JSON.stringify(r.json));
  const hourly = devLog.length;
  assert.equal((await fetch(`${BASE}/cdn-cgi/local/scheduled?cron=${encodeURIComponent('47 * * * *')}`)).status, 200);
  await new Promise((done) => setTimeout(done, 1500));
  assert.doesNotMatch(devLog.slice(hourly), /Uncaught|Error|failed/i);
  step('🌙 a winner changed, the night closed and emailed, a line of "Changes to my record" disputed (🚩), my nights; the hourly cron closes the rest');
  // 🔤 look-alike names on D1 (migration 0016, 2026-12-09): "Dее" (a Cyrillic е twice) refused next to Dee; then every
  // skeleton forgotten, as an older database has them - the cron below writes them again (src/name-lookalikes.ts)
  r = await call('POST', `/spaces/${third}/players`, { name: 'D\u0435\u0435' });
  assert.equal(r.status, 409, JSON.stringify(r.json));
  assert.deepEqual([r.json.error, r.json.like], ['name_lookalike', 'Dee']);
  wrangler(['d1', 'execute', 'DB', '--local', '--persist-to', persist, '--command', 'UPDATE players SET name_skel = NULL']);
  wrangler(['d1', 'execute', 'DB', '--local', '--persist-to', persist, '--command', 'UPDATE club_players SET name_skel = NULL']);
  step('🔤 a look-alike of a roster name refused on D1 (409 name_lookalike, like: Dee)');

  const logBefore = devLog.length;
  const cron = await fetch(`${BASE}/cdn-cgi/local/scheduled?cron=${encodeURIComponent('17 3 * * *')}`);
  assert.equal(cron.status, 200);
  await new Promise((done) => setTimeout(done, 1500));
  assert.doesNotMatch(devLog.slice(logBefore), /Uncaught|Error|failed/i);
  step('the daily cron (accounts + spaces clean-up) runs on D1 without an error');
  const unfilled = JSON.parse(
    wrangler(['d1', 'execute', 'DB', '--local', '--persist-to', persist, '--json', '--command', 'SELECT (SELECT COUNT(*) FROM players WHERE name_skel IS NULL) + (SELECT COUNT(*) FROM club_players WHERE name_skel IS NULL) AS n, (SELECT name_skel FROM club_players WHERE name = \'Dee\') AS dee']),
  ) as Array<{ results: Array<{ n: number; dee: string }> }>;
  assert.deepEqual(unfilled[0]?.results[0], { n: 0, dee: 'dee' });
  step('...and fills every name skeleton again (none left, Dee is "dee")');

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
