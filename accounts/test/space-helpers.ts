// Fixtures for the spaces (shared sessions) tests: a harness whose ADMIN_EMAILS names a site manager,
// and a "world" - one space with its owner, a manager and a player, plus an outsider, a site manager,
// a signed-out browser and a session for an unconfirmed address.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createSession } from '../src/store.ts';
import { Harness, type Client, type HarnessOptions, type Reply } from './helpers.ts';

export const ADMIN_EMAIL = 'boss@example.com';
export const SPACE_NAME = "Tuesday 8-Ball at Joe's";

/**
 * How long before it was made a Club made with createSpace (below) began: 66 days. The tests record games one by one
 * from 2026-11-07 on (test/club-helpers.ts nextTs), "now" being 2026-12-06, and since 2026-12-09 a game dated before
 * its Club existed is refused (src/clubs.ts) - a test that needs a Club made now (🚩 "new and busy") says so.
 */
export const CLUBS_BEGAN_EARLIER_MS = 66 * 86_400_000;

export function spaceHarness(options: HarnessOptions = {}): Harness {
  return new Harness({ ...options, env: { ADMIN_EMAILS: `Someone@Elsewhere.example, ${ADMIN_EMAIL.toUpperCase()}`, ...options.env } });
}

export interface Person {
  client: Client;
  user: { id: string; email: string };
}

export interface World {
  spaceId: string;
  inviteCode: string;
  owner: Person;
  manager: Person;
  player: Person;
  outsider: Person;
  admin: Person;
  signedOut: Client;
  unconfirmed: Person;
}

export type RoleName = 'owner' | 'manager' | 'player' | 'outsider' | 'signedOut' | 'unconfirmed' | 'admin';
export const ROLE_NAMES: RoleName[] = ['owner', 'manager', 'player', 'outsider', 'signedOut', 'unconfirmed', 'admin'];

export function clientOf(w: World, role: RoleName): Client {
  return role === 'signedOut' ? w.signedOut : w[role].client;
}

let counter = 0;

/** Signs up, confirms and signs in a new person (unique address unless given). */
export async function person(h: Harness, email?: string, name?: string): Promise<Person> {
  counter += 1;
  return h.signedIn(email ?? `person${counter}@example.com`, undefined, name);
}

/** The site manager: ADMIN_EMAIL, its password set with "Forgot password" (what isSiteManager needs). */
export async function siteManagerPerson(h: Harness, email = ADMIN_EMAIL, name?: string): Promise<Person> {
  return h.signedInWithReset(email, undefined, name);
}

/** An unconfirmed account with a session put straight into the database (the API never gives it one). */
export async function unconfirmedPerson(h: Harness, email?: string): Promise<Person> {
  counter += 1;
  const { user } = await h.signup(email ?? `unconfirmed${counter}@example.com`);
  const client = h.client();
  client.cookie = await createSession(h.db, user.id, 'planted', h.now);
  return { client, user };
}

export function expectStatus(r: Reply, status: number, label = ''): void {
  assert.equal(r.status, status, `${label} expected ${status}, got ${r.status}: ${JSON.stringify(r.json)}`);
}

export async function createSpace(client: Client, name = SPACE_NAME): Promise<{ id: string; inviteCode: string; reply: Reply }> {
  const reply = await client.post('/spaces', { name });
  expectStatus(reply, 201, 'create space');
  // (began 66 days ago: CLUBS_BEGAN_EARLIER_MS)
  await client.harness.db.prepare('UPDATE spaces SET created_at = created_at - ?2 WHERE id = ?1').bind(reply.json.space.id, CLUBS_BEGAN_EARLIER_MS).run();
  return { id: reply.json.space.id, inviteCode: reply.json.space.inviteCode, reply };
}

/**
 * Hands a space over (2026-12-07, Clubs part 2: a hand-over waits for the new owner): `by` (the owner or a site
 * manager) offers it to `to`, who accepts. Returns the acceptance's answer.
 */
export async function handOver(by: Client, to: Person, spaceId: string): Promise<Reply> {
  expectStatus(await by.post(`/spaces/${spaceId}/transfer`, { userId: to.user.id }), 202, 'offer the hand-over');
  const r = await to.client.post(`/spaces/${spaceId}/transfer/accept`, {});
  expectStatus(r, 200, 'accept the hand-over');
  return r;
}

/**
 * `who` joins with the code - a player at once (2026-12-07); as a manager, they're a player too and `approver`
 * approves their manager request.
 */
export async function joinVia(
  approver: Client,
  who: Client,
  spaceId: string,
  inviteCode: string,
  as: 'player' | 'manager' = 'player',
): Promise<void> {
  const joined = await who.post('/spaces/join', { inviteCode, as });
  if (as === 'player') {
    expectStatus(joined, 200, 'join');
    return;
  }
  expectStatus(joined, 202, 'join as manager');
  const ok = await approver.post(`/spaces/${spaceId}/requests/${joined.json.request.id}/approve`, {});
  expectStatus(ok, 200, `approve ${as}`);
}

/**
 * A pending join request as one made before joining with the code was immediate (they stay answerable on
 * /manage after the deploy): put straight into the database. Returns its id.
 */
export async function legacyJoinRequest(h: Harness, spaceId: string, userId: string): Promise<string> {
  const id = randomUUID();
  await h.db
    .prepare("INSERT INTO space_requests (id, space_id, user_id, kind, status, created_at) VALUES (?1, ?2, ?3, 'join', 'pending', ?4)")
    .bind(id, spaceId, userId, h.now)
    .run();
  return id;
}

export async function world(h: Harness): Promise<World> {
  const owner = await person(h, undefined, 'Olive Owner');
  const manager = await person(h, undefined, 'Manny Manager');
  const player = await person(h, undefined, 'Pat Player');
  const outsider = await person(h);
  const admin = await siteManagerPerson(h, ADMIN_EMAIL, 'The Boss');
  const unconfirmed = await unconfirmedPerson(h);
  const { id, inviteCode } = await createSpace(owner.client);
  await joinVia(owner.client, player.client, id, inviteCode);
  await joinVia(owner.client, manager.client, id, inviteCode, 'manager');
  return { spaceId: id, inviteCode, owner, manager, player, outsider, admin, signedOut: h.client(), unconfirmed };
}

export async function count(h: Harness, sql: string, ...values: Array<string | number>): Promise<number> {
  return (await h.db.prepare(sql).bind(...values).first<{ n: number }>())?.n ?? -1;
}

export async function roleIn(h: Harness, spaceId: string, userId: string): Promise<string | null> {
  const row = await h.db
    .prepare('SELECT role FROM space_members WHERE space_id = ?1 AND user_id = ?2')
    .bind(spaceId, userId)
    .first<{ role: string }>();
  return row?.role ?? null;
}
