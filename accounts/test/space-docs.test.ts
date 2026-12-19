// Spaces' documents - the synced data: writes with versions (all or nothing), conflicts, deletions,
// change polling with a cursor, paging and answer budgets, resync after forgotten deletions, limits and
// quotas, the first upload, and the write guard under concurrency (store level).
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { SqlDatabase, SqlStatement } from '../src/db.ts';
import { cleanupSpaces, docMeta, MAX_DOC_VALUE_BYTES, TOMBSTONE_TTL_MS, writeDocs, type Actor, type DocOp } from '../src/space-store.ts';
import { jsonShapeProblem } from '../src/validate.ts';
import type { Client, Harness } from './helpers.ts';
import { count, createSpace, expectStatus, person, spaceHarness, world, type World } from './space-helpers.ts';

const DAY = 24 * 60 * 60 * 1000;
const STATE = 'poolMasterCounter.state.v2';

let h: Harness;
beforeEach(() => {
  h = spaceHarness();
});
afterEach(() => {
  h.close();
});

function write(client: Client, spaceId: string, ops: unknown[]) {
  return client.post(`/spaces/${spaceId}/docs/write`, { ops });
}

function changes(client: Client, spaceId: string, query = 'since=0') {
  return client.get(`/spaces/${spaceId}/docs/changes?${query}`);
}

async function sizeMatches(spaceId: string): Promise<void> {
  const space = await h.db.prepare('SELECT size_bytes, doc_count FROM spaces WHERE id = ?1').bind(spaceId).first<any>();
  assert.equal(space.size_bytes, await count(h, 'SELECT COALESCE(SUM(size), 0) AS n FROM space_docs WHERE space_id = ?1', spaceId));
  assert.equal(space.doc_count, await count(h, 'SELECT COUNT(*) AS n FROM space_docs WHERE space_id = ?1 AND deleted = 0', spaceId));
}

describe('writing and reading documents', () => {
  it('round-trips any JSON value exactly, and players read what managers write', async () => {
    const w = await world(h);
    const values: Record<string, unknown> = {
      [STATE]: { players: ['Luc', 'Zoë 🎱'], scores: [5, 3], nested: { deep: [null, true, 1.5e-7] } },
      'poolMasterCounter.theme.v1': 'dark',
      'poolMasterCounter.ratings.v1': [],
      'pmc-room-plan': null,
      'odd.chars': '</script><script>alert(1)</script>  "\\',
    };
    const ops = Object.entries(values).map(([key, value]) => ({ key, baseVersion: 0, value }));
    const r = await write(w.manager.client, w.spaceId, ops);
    assert.equal(r.status, 200);
    assert.equal(r.json.seq, 5);
    assert.deepEqual(
      r.json.docs.map((d: any) => [d.key, d.version, d.seq, d.deleted]),
      ops.map((o, i) => [o.key, 1, i + 1, false]),
    );
    const got = await changes(w.player.client, w.spaceId);
    assert.equal(got.status, 200);
    assert.match(got.headers.get('content-type') ?? '', /^application\/json/);
    assert.match(got.headers.get('content-security-policy') ?? '', /default-src 'none'/);
    assert.equal(got.json.seq, 5);
    assert.equal(got.json.next, 5);
    assert.equal(got.json.more, false);
    assert.equal(got.json.resync, false);
    for (const d of got.json.docs) {
      assert.deepEqual(Object.keys(d).sort(), ['deleted', 'key', 'seq', 'updatedAt', 'value', 'version']);
      assert.deepEqual(d.value, values[d.key]);
    }
    const one = await w.player.client.post(`/spaces/${w.spaceId}/docs/get`, { keys: [STATE, 'never.written'] });
    assert.deepEqual(one.json.docs[0].value, values[STATE]);
    assert.deepEqual(one.json.missing, ['never.written']);
    assert.deepEqual(one.json.omitted, []);
    const view = await w.player.client.get(`/spaces/${w.spaceId}`);
    assert.equal(view.json.space.seq, 5);
    assert.equal(view.json.space.docCount, 5);
    await sizeMatches(w.spaceId);
  });

  it('updates with the version read; polling from a cursor gets only what changed', async () => {
    const w = await world(h);
    await write(w.owner.client, w.spaceId, [
      { key: 'a', baseVersion: 0, value: 1 },
      { key: 'b', baseVersion: 0, value: 2 },
    ]);
    const r = await write(w.owner.client, w.spaceId, [{ key: 'a', baseVersion: 1, value: 10 }]);
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.docs, [{ key: 'a', version: 2, seq: 3, deleted: false }]);
    const since = await changes(w.player.client, w.spaceId, 'since=2');
    assert.deepEqual(
      since.json.docs.map((d: any) => [d.key, d.version, d.value]),
      [['a', 2, 10]],
    );
    const nothing = await changes(w.player.client, w.spaceId, 'since=3');
    assert.deepEqual(nothing.json.docs, []);
    assert.equal(nothing.json.next, 3);
  });

  it('a stale version is a conflict: nothing in the batch is written, the current version and value come back', async () => {
    const w = await world(h);
    await write(w.owner.client, w.spaceId, [{ key: 'a', baseVersion: 0, value: { by: 'owner' } }]);
    const r = await write(w.manager.client, w.spaceId, [
      { key: 'brand.new', baseVersion: 0, value: 'x' },
      { key: 'a', baseVersion: 0, value: { by: 'manager' } },
    ]);
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'conflict');
    assert.deepEqual(
      r.json.conflicts.map((c: any) => [c.key, c.version, c.deleted, c.value]),
      [['a', 1, false, { by: 'owner' }]],
    );
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_docs WHERE doc_key = 'brand.new'"), 0);
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}`)).json.space.seq, 1);
    // resolved: written on top of what came back
    expectStatus(await write(w.manager.client, w.spaceId, [{ key: 'a', baseVersion: 1, value: { by: 'both' } }]), 200);
  });

  it('deletes leave a tombstone other devices see; a new document can take the key again', async () => {
    const w = await world(h);
    await write(w.owner.client, w.spaceId, [{ key: 'a', baseVersion: 0, value: 'hello' }]);
    const del = await write(w.owner.client, w.spaceId, [{ key: 'a', baseVersion: 1, delete: true }]);
    assert.deepEqual(del.json.docs, [{ key: 'a', version: 2, seq: 2, deleted: true }]);
    const seen = await changes(w.player.client, w.spaceId, 'since=1');
    assert.deepEqual(
      seen.json.docs.map((d: any) => [d.key, d.version, d.deleted, d.value]),
      [['a', 2, true, null]],
    );
    const got = await w.player.client.post(`/spaces/${w.spaceId}/docs/get`, { keys: ['a'] });
    assert.equal(got.json.docs[0].deleted, true);
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}`)).json.space.docCount, 0);
    // deleting what isn't there (any more) changes nothing
    const again = await write(w.owner.client, w.spaceId, [{ key: 'a', baseVersion: 0, delete: true }, { key: 'zz', baseVersion: 0, delete: true }]);
    assert.equal(again.status, 200);
    assert.equal(again.json.seq, 2);
    // a stale delete is a conflict too
    assert.equal((await write(w.owner.client, w.spaceId, [{ key: 'a', baseVersion: 1, delete: true }])).status, 409);
    const back = await write(w.owner.client, w.spaceId, [{ key: 'a', baseVersion: 0, value: 'again' }]);
    assert.deepEqual(back.json.docs, [{ key: 'a', version: 3, seq: 3, deleted: false }]);
    await sizeMatches(w.spaceId);
  });

  it('pages through changes with the cursor, with or without values', async () => {
    const w = await world(h);
    await write(
      w.owner.client,
      w.spaceId,
      Array.from({ length: 5 }, (_, i) => ({ key: `k${i}`, baseVersion: 0, value: i })),
    );
    const keys: string[] = [];
    let since = 0;
    for (let page = 0; page < 10; page++) {
      const r = await changes(w.player.client, w.spaceId, `since=${since}&limit=2`);
      keys.push(...r.json.docs.map((d: any) => d.key));
      since = r.json.next;
      if (!r.json.more) break;
    }
    assert.deepEqual(keys, ['k0', 'k1', 'k2', 'k3', 'k4']);
    assert.equal(since, 5);
    const bare = await changes(w.player.client, w.spaceId, 'since=0&values=0&limit=2000');
    assert.equal(bare.json.docs.length, 5);
    assert.equal(bare.json.docs[0].value, undefined);
    assert.equal((await changes(w.player.client, w.spaceId, 'limit=501')).status, 400);
    assert.equal((await changes(w.player.client, w.spaceId, 'since=-1')).status, 400);
    assert.equal((await changes(w.player.client, w.spaceId, 'since=abc')).status, 400);
  });

  it('keeps answers to about 6 MB of values: the rest is "more" (changes) or "omitted" (get)', async () => {
    const w = await world(h);
    const big = 'x'.repeat(1_400_000);
    for (let i = 0; i < 5; i++) expectStatus(await write(w.owner.client, w.spaceId, [{ key: `big${i}`, baseVersion: 0, value: big }]), 200);
    const first = await changes(w.player.client, w.spaceId);
    assert.equal(first.json.docs.length, 4);
    assert.equal(first.json.more, true);
    assert.equal(first.json.next, 4);
    const rest = await changes(w.player.client, w.spaceId, `since=${first.json.next}`);
    assert.deepEqual(rest.json.docs.map((d: any) => d.key), ['big4']);
    assert.equal(rest.json.more, false);
    const got = await w.player.client.post(`/spaces/${w.spaceId}/docs/get`, { keys: ['big0', 'big1', 'big2', 'big3', 'big4'] });
    assert.equal(got.json.docs.length, 4);
    assert.deepEqual(got.json.omitted, ['big4']);
  });

  it('says resync once deletions a device may have missed are forgotten (30 days)', async () => {
    const w = await world(h);
    await write(w.owner.client, w.spaceId, [
      { key: 'a', baseVersion: 0, value: 1 },
      { key: 'b', baseVersion: 0, value: 2 },
    ]);
    await write(w.owner.client, w.spaceId, [{ key: 'a', baseVersion: 1, delete: true }]);
    for (let d = 0; d < 31; d++) {
      h.advance(DAY);
      await w.player.client.get('/me');
      await w.owner.client.get('/me');
    }
    await cleanupSpaces(h.db, h.now);
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM space_docs WHERE deleted = 1'), 0);
    const stale = await changes(w.player.client, w.spaceId, 'since=1');
    assert.equal(stale.json.resync, true);
    assert.deepEqual(stale.json.docs, []);
    const fresh = await changes(w.player.client, w.spaceId, 'since=0');
    assert.equal(fresh.json.resync, false);
    assert.deepEqual(fresh.json.docs.map((d: any) => d.key), ['b']);
    assert.equal((await changes(w.player.client, w.spaceId, `since=${fresh.json.next}`)).json.resync, false);
    assert.equal((await changes(w.player.client, w.spaceId, 'since=999')).json.resync, true);
    await sizeMatches(w.spaceId);
    // a write after the clean-up starts from the counter it moved on
    expectStatus(await write(w.owner.client, w.spaceId, [{ key: 'c', baseVersion: 0, value: 3 }]), 200);
  });
});

describe('managers-only documents ("private:" keys)', () => {
  const CONTACTS = 'private:poolMasterCounter.contacts.v1';
  const SAMPLES = 'private:idb:pmc-big:cameraEnrollments';
  const PART = 'private:idb:pmc-big:resetSnapshots:part:Gen12345:0';
  const GONE = 'private:old.thing';
  const NEVER = 'private:never.written';

  // public and private documents interleaved, one private one deleted: seq 1-6 written, 7 the deletion
  async function fill(w: World): Promise<void> {
    expectStatus(await write(w.manager.client, w.spaceId, [
      { key: STATE, baseVersion: 0, value: '{"players":[]}' },
      { key: CONTACTS, baseVersion: 0, value: '{"Luc":{"email":"luc@example.com","phone":"555-0101"}}' },
      { key: 'poolMasterCounter.rosters.v1', baseVersion: 0, value: '[]' },
      { key: SAMPLES, baseVersion: 0, value: { Luc: { descriptors: [[0.1, 0.2]] } } },
      { key: GONE, baseVersion: 0, value: 'secret-ish' },
      { key: PART, baseVersion: 0, value: '"part text"' },
    ]), 200);
    expectStatus(await write(w.owner.client, w.spaceId, [{ key: GONE, baseVersion: 1, delete: true }]), 200);
  }
  async function allChanges(client: Client, spaceId: string, query: string): Promise<{ keys: string[]; bodies: string; next: number; pages: number }> {
    const keys: string[] = [];
    let since = 0, bodies = '', pages = 0;
    for (; pages < 50; pages++) {
      const r = await changes(client, spaceId, `since=${since}&${query}`);
      expectStatus(r, 200, 'changes');
      bodies += JSON.stringify(r.json);
      keys.push(...r.json.docs.map((d: any) => d.key));
      since = r.json.next;
      if (!r.json.more) { pages++; break; }
    }
    return { keys, bodies, next: since, pages };
  }

  it('a player never gets them from changes - no value, no key, no tombstone - with or without values, in any page size', async () => {
    const w = await world(h);
    await fill(w);
    for (const query of ['limit=100', 'limit=1', 'limit=2', 'values=0&limit=2000', 'values=0&limit=1']) {
      const got = await allChanges(w.player.client, w.spaceId, query);
      assert.deepEqual(got.keys, [STATE, 'poolMasterCounter.rosters.v1'], query);
      assert.doesNotMatch(got.bodies, /private:|luc@example\.com|555-0101|descriptors|secret-ish|part text/, query);
      // (the cursor moves on over the gaps: it ends at the space's counter, so nothing is missed or repeated)
      assert.equal(got.next, 7, query);
    }
    // polling from where it is: a private change only - nothing to see, the cursor moves on
    expectStatus(await write(w.manager.client, w.spaceId, [{ key: CONTACTS, baseVersion: 1, value: '{}' }]), 200);
    const quiet = await changes(w.player.client, w.spaceId, 'since=7');
    assert.deepEqual(quiet.json.docs, []);
    assert.equal(quiet.json.more, false);
    assert.equal(quiet.json.next, 8);
    // ...then a public one: seen, once
    expectStatus(await write(w.manager.client, w.spaceId, [{ key: 'a', baseVersion: 0, value: 1 }]), 200);
    const after = await changes(w.player.client, w.spaceId, 'since=8');
    assert.deepEqual(after.json.docs.map((d: any) => [d.key, d.seq]), [['a', 9]]);
    assert.equal(after.json.next, 9);
  });

  it('a player asking for them by key gets "missing" - the same for one that exists, one deleted and one never written', async () => {
    const w = await world(h);
    await fill(w);
    const r = await w.player.client.post(`/spaces/${w.spaceId}/docs/get`, { keys: [CONTACTS, STATE, GONE, NEVER, PART, SAMPLES] });
    expectStatus(r, 200, 'get');
    assert.deepEqual(r.json.docs.map((d: any) => d.key), [STATE]);
    assert.deepEqual(r.json.missing, [CONTACTS, GONE, NEVER, PART, SAMPLES]);
    assert.deepEqual(r.json.omitted, []);
    assert.doesNotMatch(JSON.stringify(r.json.docs), /luc@example\.com|descriptors/);
    // one at a time: an existing key's answer is exactly a never-written key's (but for the key itself)
    const one = await w.player.client.post(`/spaces/${w.spaceId}/docs/get`, { keys: [CONTACTS] });
    const none = await w.player.client.post(`/spaces/${w.spaceId}/docs/get`, { keys: [NEVER] });
    assert.equal(JSON.stringify(one.json).replace(CONTACTS, 'K'), JSON.stringify(none.json).replace(NEVER, 'K'));
    // and writing stays the managers' (403 for any key)
    expectStatus(await write(w.player.client, w.spaceId, [{ key: NEVER, baseVersion: 0, value: 1 }]), 403);
  });

  it('the owner, a manager and a site manager (not a member) read them in changes and by key', async () => {
    const w = await world(h);
    await fill(w);
    for (const who of [w.owner, w.manager, w.admin]) {
      const got = await allChanges(who.client, w.spaceId, 'limit=2');
      assert.deepEqual(got.keys, [STATE, CONTACTS, 'poolMasterCounter.rosters.v1', SAMPLES, PART, GONE]);
      assert.equal(got.next, 7);
      const r = await who.client.post(`/spaces/${w.spaceId}/docs/get`, { keys: [CONTACTS, GONE, NEVER, SAMPLES] });
      assert.deepEqual(r.json.docs.map((d: any) => [d.key, d.deleted]), [[CONTACTS, false], [GONE, true], [SAMPLES, false]]);
      assert.equal(r.json.docs[0].value, '{"Luc":{"email":"luc@example.com","phone":"555-0101"}}');
      assert.deepEqual(r.json.missing, [NEVER]);
    }
  });

  it('follows the role: a player made a manager reads them; a manager made a player no longer does', async () => {
    const w = await world(h);
    await fill(w);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/role`, { role: 'manager' }), 200);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.manager.user.id}/role`, { role: 'player' }), 200);
    assert.ok((await allChanges(w.player.client, w.spaceId, 'limit=100')).keys.includes(CONTACTS));
    const demoted = await allChanges(w.manager.client, w.spaceId, 'limit=100');
    assert.deepEqual(demoted.keys, [STATE, 'poolMasterCounter.rosters.v1']);
    const r = await w.manager.client.post(`/spaces/${w.spaceId}/docs/get`, { keys: [CONTACTS] });
    assert.deepEqual(r.json.missing, [CONTACTS]);
  });
});

describe('document limits', () => {
  for (const [label, op, field] of [
    ['a key with a slash', { key: 'a/b', baseVersion: 0, value: 1 }, 'ops[0].key'],
    ['an empty key', { key: '', baseVersion: 0, value: 1 }, 'ops[0].key'],
    ['a 201-character key', { key: 'k'.repeat(201), baseVersion: 0, value: 1 }, 'ops[0].key'],
    ['the AI API key', { key: 'poolMasterCounter.anthropicApiKey.v1', baseVersion: 0, value: 'sk-ant-x' }, 'ops[0].key'],
    ['the Challonge client secret', { key: 'poolMasterCounter.challongeClientSecret.v1', baseVersion: 0, value: 's' }, 'ops[0].key'],
    ['the Drive token', { key: 'poolMasterCounter.driveBrowserToken.v1', baseVersion: 0, value: 't' }, 'ops[0].key'],
    // security review 2026-12-06: a client copying documents into an object by key (cache[doc.key] = ...)
    // would have its prototype replaced by whatever a manager wrote under "__proto__"
    ['the key __proto__', { key: '__proto__', baseVersion: 0, value: { isAdmin: true } }, 'ops[0].key'],
    ['the key constructor', { key: 'constructor', baseVersion: 0, value: 1 }, 'ops[0].key'],
    ['the key prototype', { key: 'Prototype', baseVersion: 0, value: 1 }, 'ops[0].key'],
    ['a key holding __proto__', { key: 'x.__proto__.y', baseVersion: 0, value: 1 }, 'ops[0].key'],
    ['a negative baseVersion', { key: 'a', baseVersion: -1, value: 1 }, 'ops[0].baseVersion'],
    ['a fractional baseVersion', { key: 'a', baseVersion: 1.5, value: 1 }, 'ops[0].baseVersion'],
    ['a string baseVersion', { key: 'a', baseVersion: '0', value: 1 }, 'ops[0].baseVersion'],
    ['no value', { key: 'a', baseVersion: 0 }, 'ops[0].value'],
    ['a delete with a value', { key: 'a', baseVersion: 0, delete: true, value: 1 }, 'ops[0].delete'],
    ['delete: false', { key: 'a', baseVersion: 0, delete: false }, 'ops[0].delete'],
    ['an unexpected field', { key: 'a', baseVersion: 0, value: 1, updatedBy: 'someone' }, 'ops[0].updatedBy'],
    ['a non-object op', 'a', 'ops[0]'],
  ] as const) {
    it(`refuses ${label}`, async () => {
      const w = await world(h);
      const r = await write(w.owner.client, w.spaceId, [op]);
      assert.equal(r.status, 400, JSON.stringify(r.json));
      assert.equal(r.json.field, field);
    });
  }

  it('keeps the keypad and clicker settings (they only look like keys)', async () => {
    const w = await world(h);
    const r = await write(w.owner.client, w.spaceId, [
      { key: 'poolMasterCounter.keypadSpeechEnabled.v1', baseVersion: 0, value: true },
      { key: 'poolMasterCounter.voiceClickerKey.v1', baseVersion: 0, value: 'F5' },
    ]);
    assert.equal(r.status, 200);
  });

  it('refuses empty, too many and repeated ops', async () => {
    const w = await world(h);
    assert.equal((await write(w.owner.client, w.spaceId, [])).status, 400);
    const many = Array.from({ length: 101 }, (_, i) => ({ key: `k${i}`, baseVersion: 0, value: i }));
    assert.equal((await write(w.owner.client, w.spaceId, many)).json.field, 'ops');
    const twice = await write(w.owner.client, w.spaceId, [
      { key: 'a', baseVersion: 0, value: 1 },
      { key: 'a', baseVersion: 0, value: 2 },
    ]);
    assert.equal(twice.json.field, 'ops[1].key');
    assert.equal((await w.owner.client.post(`/spaces/${w.spaceId}/docs/get`, { keys: Array.from({ length: 101 }, (_, i) => `k${i}`) })).status, 400);
    assert.equal((await w.owner.client.post(`/spaces/${w.spaceId}/docs/get`, { keys: ['../etc'] })).status, 400);
  });

  it('refuses a value over 1.5 MB (413) and a body over 8 MiB', async () => {
    const w = await world(h);
    const tooBig = await write(w.owner.client, w.spaceId, [{ key: 'a', baseVersion: 0, value: 'x'.repeat(MAX_DOC_VALUE_BYTES) }]);
    assert.equal(tooBig.status, 413);
    assert.equal(tooBig.json.field, 'ops[0].value');
    // multi-byte characters count as their UTF-8 bytes
    const emoji = await write(w.owner.client, w.spaceId, [{ key: 'a', baseVersion: 0, value: '🎱'.repeat(400_000) }]);
    assert.equal(emoji.status, 413);
    const justFits = await write(w.owner.client, w.spaceId, [{ key: 'a', baseVersion: 0, value: 'x'.repeat(MAX_DOC_VALUE_BYTES - 2) }]);
    assert.equal(justFits.status, 200);
    const huge = Array.from({ length: 6 }, (_, i) => ({ key: `h${i}`, baseVersion: 0, value: 'y'.repeat(1_450_000) }));
    const r = await write(w.owner.client, w.spaceId, huge);
    assert.equal(r.status, 413);
    assert.equal(r.json.error, 'payload_too_large');
  });

  it("refuses writes past the space's quota, and deleting frees room", async () => {
    h.close();
    h = spaceHarness({ env: { SPACE_QUOTA_BYTES: '10000' } });
    const w = await world(h);
    expectStatus(await write(w.owner.client, w.spaceId, [{ key: 'a', baseVersion: 0, value: 'x'.repeat(8000) }]), 200);
    const over = await write(w.owner.client, w.spaceId, [{ key: 'b', baseVersion: 0, value: 'x'.repeat(2000) }]);
    assert.equal(over.status, 413);
    assert.equal(over.json.error, 'quota_exceeded');
    assert.equal(over.json.quotaBytes, 10000);
    assert.ok(over.json.sizeBytes > 8000);
    // replacing with something smaller and adding in one batch works
    const swap = await write(w.owner.client, w.spaceId, [
      { key: 'a', baseVersion: 1, delete: true },
      { key: 'b', baseVersion: 0, value: 'x'.repeat(2000) },
    ]);
    assert.equal(swap.status, 200);
    await sizeMatches(w.spaceId);
  });

  // Security review 2026-12-06: deeper than SQLite's JSON limit failed json_valid and came back as
  // "503 busy, retry" (after three failed transactions); and an 8 MiB body of tiny objects parses into
  // ~170 MB, more than a Worker isolate's 128 MB.
  it('refuses values nested deeper than 1000 levels, and bodies with too many objects, before parsing them', async () => {
    const w = await world(h);
    const raw = (value: string, key = 'v') =>
      w.owner.client.post(`/spaces/${w.spaceId}/docs/write`, undefined, { rawBody: `{"ops":[{"key":"${key}","baseVersion":0,"value":${value}}]}`, headers: { 'content-type': 'application/json' } });
    expectStatus(await raw(`${'['.repeat(1000)}${']'.repeat(1000)}`, 'd1000'), 200, 'depth 1000');
    const deep = await raw(`${'['.repeat(1001)}${']'.repeat(1001)}`, 'd1001');
    expectStatus(deep, 400, 'depth 1001');
    assert.equal(deep.json.error, 'invalid_input');
    assert.equal(deep.json.field, 'ops');
    const many = await raw(`[${Array(500_001).fill('[]').join(',')}]`, 'many');
    expectStatus(many, 400, '500,001 arrays');
    assert.equal(many.json.field, 'ops');
    assert.match(many.json.message, /fewer documents/);
    // brackets and quotes inside strings are text, not structure (a localStorage value is one string)
    const text = `${'{['.repeat(300_000)}"\\ \\\\`;
    expectStatus(await raw(JSON.stringify(text), 'text'), 200, 'brackets inside a string');
    const back = await w.owner.client.post(`/spaces/${w.spaceId}/docs/get`, { keys: ['text'] });
    assert.equal(back.json.docs[0].value, text);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_docs WHERE doc_key IN ('d1001', 'many')"), 0);
  });

  // Security review 2026-12-06: a tiny document or a deletion took ~3 times what the quota counted
  // (194 bytes on disk, 68 counted), so SPACES_TOTAL_BYTES (8 GiB) didn't keep the database under D1's
  // 10 GB - where sign-in stops for everyone too.
  it('counts at least what tiny documents and deletions really take on disk', async () => {
    const w = await world(h);
    const actor: Actor = { userId: w.owner.user.id, siteManager: false };
    const onDisk = () => {
      const pages = h.db.raw.prepare('PRAGMA page_count').get() as { page_count: number };
      const size = h.db.raw.prepare('PRAGMA page_size').get() as { page_size: number };
      return pages.page_count * size.page_size;
    };
    // short keys in a scattered order (what someone filling the database would send)
    const keys = Array.from({ length: 3000 }, (_, i) => ((i * 7919) % 3000).toString(36));
    const before = onDisk();
    for (let b = 0; b < keys.length; b += 100) {
      const ops = keys.slice(b, b + 100).map((key) => ({ key, baseVersion: 0, text: '0', bytes: 1 }));
      assert.equal((await writeDocs(h.db, { spaceId: w.spaceId, actor, ops, now: h.now, quotaBytes: 1e9, totalBytes: 1e12 })).kind, 'ok');
    }
    for (let b = 0; b < 2000; b += 100) {
      const ops = keys.slice(b, b + 100).map((key) => ({ key, baseVersion: 1, text: null, bytes: 0 }));
      assert.equal((await writeDocs(h.db, { spaceId: w.spaceId, actor, ops, now: h.now, quotaBytes: 1e9, totalBytes: 1e12 })).kind, 'ok');
    }
    const real = onDisk() - before;
    const counted = await count(h, 'SELECT size_bytes AS n FROM spaces WHERE id = ?1', w.spaceId);
    assert.ok(counted >= real, `the quota counted ${counted} bytes for rows taking ${real} on disk`);
    await sizeMatches(w.spaceId);
  });

  it('refuses writes when the whole database is at its cap (507)', async () => {
    h.close();
    h = spaceHarness({ env: { SPACES_TOTAL_BYTES: '5000' } });
    const w = await world(h);
    const r = await write(w.owner.client, w.spaceId, [{ key: 'a', baseVersion: 0, value: 'x'.repeat(6000) }]);
    assert.equal(r.status, 507);
    assert.equal(r.json.error, 'storage_full');
  });

  it('limits write batches per user', async () => {
    h.close();
    h = spaceHarness({ rateLimits: { spaceWriteUser: { limit: 3, windowMs: 60_000 } } });
    const w = await world(h);
    for (let i = 0; i < 3; i++) expectStatus(await write(w.owner.client, w.spaceId, [{ key: `k${i}`, baseVersion: 0, value: i }]), 200);
    const r = await write(w.owner.client, w.spaceId, [{ key: 'k9', baseVersion: 0, value: 9 }]);
    assert.equal(r.status, 429);
    // the others in the space aren't affected
    expectStatus(await write(w.manager.client, w.spaceId, [{ key: 'k9', baseVersion: 0, value: 9 }]), 200);
  });
});

describe('the first upload (switching to the online database)', () => {
  it('uploads everything into a new space in batches, resumes after a lost answer, splits big values into parts', async () => {
    const owner = await person(h);
    const { id } = await createSpace(owner.client, 'My data');
    const local: Record<string, unknown> = {};
    for (let i = 0; i < 250; i++) local[`poolMasterCounter.k${String(i).padStart(3, '0')}`] = { i, name: `Player ${i}` };
    const keys = Object.keys(local);
    for (let start = 0; start < keys.length; start += 100) {
      const ops = keys.slice(start, start + 100).map((key) => ({ key, baseVersion: 0, value: local[key] }));
      expectStatus(await write(owner.client, id, ops), 200);
    }
    // The answer to the last batch was "lost": sending it again conflicts, with values equal to ours.
    const retry = await write(
      owner.client,
      id,
      keys.slice(200).map((key) => ({ key, baseVersion: 0, value: local[key] })),
    );
    assert.equal(retry.status, 409);
    assert.ok(retry.json.conflicts.every((c: any) => JSON.stringify(c.value) === JSON.stringify(local[c.key])));
    const listed = await changes(owner.client, id, 'since=0&values=0&limit=2000');
    assert.equal(listed.json.docs.length, 250);
    assert.ok(listed.json.docs.every((d: any) => d.version === 1));

    // A 3 MB value as a manifest and parts, written together.
    const bigText = JSON.stringify({ log: 'g'.repeat(3_000_000) });
    const parts: string[] = [];
    for (let at = 0; at < bigText.length; at += 400_000) parts.push(bigText.slice(at, at + 400_000));
    const gen = 'g1';
    const ops = [
      ...parts.map((p, i) => ({ key: `poolMasterCounter.gameLogs.v1:part:${gen}:${i}`, baseVersion: 0, value: p })),
      { key: 'poolMasterCounter.gameLogs.v1', baseVersion: 0, value: { $pmcParts: { gen, count: parts.length, length: bigText.length } } },
    ];
    expectStatus(await write(owner.client, id, ops), 200);
    const manifest = await owner.client.post(`/spaces/${id}/docs/get`, { keys: ['poolMasterCounter.gameLogs.v1'] });
    const m = manifest.json.docs[0].value.$pmcParts;
    const back = await owner.client.post(`/spaces/${id}/docs/get`, {
      keys: Array.from({ length: m.count }, (_, i) => `poolMasterCounter.gameLogs.v1:part:${m.gen}:${i}`),
    });
    let text = back.json.docs.map((d: any) => d.value).join('');
    for (const key of back.json.omitted) {
      const more = await owner.client.post(`/spaces/${id}/docs/get`, { keys: [key] });
      text += more.json.docs[0].value;
    }
    assert.equal(text, bigText);
    const view = await owner.client.get(`/spaces/${id}`);
    assert.equal(view.json.space.docCount, 250 + parts.length + 1);
    await sizeMatches(id);
  });
});

describe('the write guard (store level)', () => {
  /** A database whose next batch first lets `interloper` run - another writer getting in first. */
  function racing(db: SqlDatabase, interloper: () => Promise<unknown>): SqlDatabase {
    let armed = true;
    return {
      prepare: (sql: string) => db.prepare(sql),
      batch: async (statements: SqlStatement[]) => {
        if (armed) {
          armed = false;
          await interloper();
        }
        return db.batch(statements);
      },
    };
  }

  function op(key: string, value: unknown, baseVersion = 0): DocOp {
    const text = JSON.stringify(value);
    return { key, baseVersion, text, bytes: Buffer.byteLength(text) };
  }

  async function setup(): Promise<{ w: World; owner: Actor; manager: Actor }> {
    const w = await world(h);
    return { w, owner: { userId: w.owner.user.id, siteManager: false }, manager: { userId: w.manager.user.id, siteManager: false } };
  }

  const limits = { quotaBytes: 1e9, totalBytes: 1e12 };

  it('another write getting in first: different keys - both land, numbered in order', async () => {
    const { w, owner, manager } = await setup();
    const db = racing(h.db, () => writeDocs(h.db, { spaceId: w.spaceId, actor: manager, ops: [op('m', 1)], now: h.now, ...limits }));
    const r = await writeDocs(db, { spaceId: w.spaceId, actor: owner, ops: [op('o', 2)], now: h.now, ...limits });
    assert.equal(r.kind, 'ok');
    const meta = await docMeta(h.db, w.spaceId, ['m', 'o']);
    assert.equal(meta.get('m')?.seq, 1);
    assert.equal(meta.get('o')?.seq, 2);
    assert.equal(await count(h, 'SELECT seq AS n FROM spaces WHERE id = ?1', w.spaceId), 2);
    await sizeMatches(w.spaceId);
  });

  it('another write getting in first: the same key - the later one is a conflict, not a lost update', async () => {
    const { w, owner, manager } = await setup();
    const db = racing(h.db, () => writeDocs(h.db, { spaceId: w.spaceId, actor: manager, ops: [op('k', 'manager')], now: h.now, ...limits }));
    const r = await writeDocs(db, { spaceId: w.spaceId, actor: owner, ops: [op('k', 'owner')], now: h.now, ...limits });
    assert.equal(r.kind, 'conflict');
    const meta = await docMeta(h.db, w.spaceId, ['k']);
    assert.equal(meta.get('k')?.version, 1);
  });

  it('a manager demoted (or a space deleted) while the write was on its way: nothing written', async () => {
    const { w, owner, manager } = await setup();
    const demote = racing(h.db, () =>
      h.db.prepare("UPDATE space_members SET role = 'player' WHERE space_id = ?1 AND user_id = ?2").bind(w.spaceId, manager.userId).run(),
    );
    assert.equal((await writeDocs(demote, { spaceId: w.spaceId, actor: manager, ops: [op('k', 1)], now: h.now, ...limits })).kind, 'gone');
    const second = await createSpace(w.owner.client, 'Second');
    const remove = racing(h.db, () => h.db.prepare('UPDATE spaces SET deleted_at = 1 WHERE id = ?1').bind(second.id).run());
    assert.equal((await writeDocs(remove, { spaceId: second.id, actor: owner, ops: [op('k', 1)], now: h.now, ...limits })).kind, 'gone');
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM space_docs'), 0);
  });

  it('others writing other documents in between never make a write fail or go round again', async () => {
    const { w, owner, manager } = await setup();
    let batches = 0;
    const db: SqlDatabase = {
      prepare: (sql: string) => h.db.prepare(sql),
      batch: async (statements: SqlStatement[]) => {
        batches += 1;
        for (let i = 0; i < 3; i++) {
          await writeDocs(h.db, { spaceId: w.spaceId, actor: manager, ops: [op(`m${batches}.${i}`, i)], now: h.now, ...limits });
        }
        return h.db.batch(statements);
      },
    };
    const r = await writeDocs(db, { spaceId: w.spaceId, actor: owner, ops: [op('o1', 1), op('o2', 2)], now: h.now, ...limits });
    assert.equal(r.kind, 'ok');
    assert.equal(batches, 1);
    if (r.kind === 'ok') {
      assert.equal(r.seq, 5);
      assert.deepEqual(r.docs.map((d) => [d.key, d.version, d.seq]), [['o1', 1, 4], ['o2', 1, 5]]);
    }
    const meta = await docMeta(h.db, w.spaceId, ['o1', 'o2']);
    assert.equal(meta.get('o1')?.seq, 4);
    assert.equal(meta.get('o2')?.seq, 5);
    await sizeMatches(w.spaceId);
  });

  it('the quota filled by someone else in between: refused, nothing written', async () => {
    const { w, owner, manager } = await setup();
    const db = racing(h.db, () =>
      writeDocs(h.db, { spaceId: w.spaceId, actor: manager, ops: [op('m', 'x'.repeat(600))], now: h.now, quotaBytes: 1000, totalBytes: 1e12 }),
    );
    const r = await writeDocs(db, { spaceId: w.spaceId, actor: owner, ops: [op('o', 'y'.repeat(600))], now: h.now, quotaBytes: 1000, totalBytes: 1e12 });
    assert.equal(r.kind, 'quota');
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_docs WHERE doc_key = 'o'"), 0);
    await sizeMatches(w.spaceId);
  });

  it('refuses more documents than a space holds', async () => {
    const { w, owner } = await setup();
    const r = await writeDocs(h.db, { spaceId: w.spaceId, actor: owner, ops: [op('a', 1), op('b', 2)], now: h.now, ...limits, maxDocs: 1 });
    assert.equal(r.kind, 'docs_limit');
  });
});

describe('jsonShapeProblem (checked before a write body is parsed)', () => {
  it('counts depth and objects/arrays outside strings only', () => {
    assert.equal(jsonShapeProblem('{"a":[[1]]}', 3, 10), null);
    assert.equal(jsonShapeProblem('{"a":[[[1]]]}', 3, 10), 'too_deep');
    assert.equal(jsonShapeProblem('[[],[],[]]', 5, 3), 'too_many');
    assert.equal(jsonShapeProblem('[[],[],[]]', 5, 4), null);
    // inside strings: brackets, escaped quotes and backslashes are text
    assert.equal(jsonShapeProblem('["[[[[{{{{", "\\"[[[[", "\\\\", "\\\\\\"{{{{"]', 1, 1), null);
    assert.equal(jsonShapeProblem('["\\\\"][[]]', 1, 10), 'too_deep');
  });
});
