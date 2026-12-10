// 🔤 Look-alike names refused and near ones offered (2026-12-09, the signed-in night test: "Zое" - with a Cyrillic о
// and е - sat next to "Zoe" at #3 on the Leaderboard and searching "Zo" didn't find it; "BigEd" was accepted next to
// "Big Ed" without a question - the owner's A8): the shared rules (js/lib/name-lookalikes.js), a word mixing alphabets
// refused wherever a player's name is read, a look-alike of a roster name refused on adding, renaming, putting back,
// a backup's merge and a member's "Player name…", each refusal in the Club's Activity and behind the 🚩 flag
// lookalike_names, 👥 Every player finding a name by its skeleton (old rows filled), and the near players among an
// Add's candidates - only from the caller's own Clubs.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import lookalikes from '../../js/lib/name-lookalikes.js';
import { fillNameSkeletons, skeleton } from '../src/name-lookalikes.ts';
import type { Harness } from './helpers.ts';
import { addPlayer, clubWorld, type ClubWorld } from './club-helpers.ts';
import { expectStatus, person, spaceHarness } from './space-helpers.ts';

let h: Harness;
let w: ClubWorld;
const ZOE_CYRILLIC = 'Z\u043e\u0435'; // "Zое": a Latin Z, then a Cyrillic о and е
const BOB_CYRILLIC = 'B\u043eb'; // "Bоb": a Cyrillic о - mixed, and nobody here looks like it
const ZOE_GREEK = '\u0396\u039f\u0395'; // "ΖΟΕ": all Greek capitals - not mixed, but a look-alike of Zoe

beforeEach(async () => {
  h = spaceHarness();
  w = await clubWorld(h);
});
afterEach(() => {
  h.close();
});

const refusals = async (spaceId = w.spaceId) =>
  (await h.db.prepare("SELECT detail, target_player_id, actor_user_id, via_site_manager FROM space_events WHERE type = 'name_lookalike_refused' AND space_id = ?1 ORDER BY id").bind(spaceId).all<{
    detail: string;
    target_player_id: string | null;
    actor_user_id: string;
    via_site_manager: number;
  }>()).results;
const rosterNames = async (spaceId = w.spaceId) => (await w.owner.client.get(`/spaces/${spaceId}/players?inactive=1`)).json.players.map((p: any) => p.name).sort();

describe('🔤 the shared rules (js/lib/name-lookalikes.js)', () => {
  it('a skeleton: look-alike letters folded into Latin, NFKC, lower case, invisible marks gone', () => {
    assert.equal(lookalikes.skeleton(ZOE_CYRILLIC), 'zoe');
    assert.equal(lookalikes.skeleton('Zoe'), 'zoe');
    assert.equal(lookalikes.skeleton(ZOE_GREEK), 'zoe', 'Greek capitals');
    assert.equal(lookalikes.skeleton('Ｚｏｅ'), 'zoe', 'full-width');
    assert.equal(lookalikes.skeleton('𝐙𝐨𝐞'), 'zoe', 'mathematical bold');
    assert.equal(lookalikes.skeleton('Z\u200bo\u00ade'), 'zoe', 'a zero-width space and a soft hyphen');
    assert.equal(lookalikes.skeleton('\u041e\u043b\u0435\u0433'), 'o\u043be\u0433', 'a Russian name (Олег) keeps its own letters: only О and е fold');
    assert.equal(skeleton(ZOE_CYRILLIC), 'zoe', 'the server runs the same file');
  });

  it('a word mixing Latin with Cyrillic or Greek letters - and nothing else', () => {
    assert.equal(lookalikes.mixedScriptWord(ZOE_CYRILLIC), ZOE_CYRILLIC);
    assert.equal(lookalikes.mixedScriptWord(`Jean-${ZOE_CYRILLIC}`), ZOE_CYRILLIC, 'one word of two');
    assert.equal(lookalikes.mixedScriptWord('Δave Smith'), 'Δave', 'Greek');
    for (const ok of ['Zoe', 'Олег', 'Γιώργος', 'José Núñez', 'Big Ed 2', 'Олег Smith', '李小龍', 'Zoë 🎱']) assert.equal(lookalikes.mixedScriptWord(ok), null, ok);
  });

  it('look-alike: the same skeleton, not the same name; near: accents, spaces, hyphens and apostrophes aside too', () => {
    assert.equal(lookalikes.looksAlike(ZOE_CYRILLIC, 'Zoe'), true);
    assert.equal(lookalikes.looksAlike('zoe', 'Zoe'), false, 'the same name is not a look-alike');
    assert.equal(lookalikes.isNear('BigEd', 'Big Ed'), true);
    assert.equal(lookalikes.isNear('Marc Andre', 'Marc-André'), true);
    assert.equal(lookalikes.isNear("Oneil", "O'Neil"), true);
    assert.equal(lookalikes.isNear(ZOE_CYRILLIC, 'Zoe'), true, 'a look-alike is near too');
    assert.equal(lookalikes.isNear('Ana', 'Anna'), false, 'a letter more is someone else');
    assert.equal(lookalikes.isNear('Bob', 'bob'), false, 'the same name is not near');
    assert.equal(lookalikes.nearest('BigEd', ['Bob', 'Big Ed']), 'Big Ed');
    assert.equal(lookalikes.lookalikeOf(ZOE_CYRILLIC, ['Bob', 'Zoe']), 'Zoe');
  });
});

describe('🔤 refused on the roster', () => {
  it('"Zое looks like Zoe": 409 name_lookalike with the roster name, nothing added, the Activity says so - never the name', async () => {
    const zoe = await addPlayer(w.manager.client, w.spaceId, 'Zoe');
    const r = await w.manager.client.post(`/spaces/${w.spaceId}/players`, { name: ZOE_CYRILLIC });
    expectStatus(r, 409, 'a look-alike');
    assert.equal(r.json.error, 'name_lookalike');
    assert.equal(r.json.like, 'Zoe');
    assert.equal(r.json.field, 'name');
    assert.equal(r.json.message, `${ZOE_CYRILLIC} looks like Zoe`);
    assert.deepEqual(await rosterNames(), ['Zoe']);
    const [line] = await refusals();
    assert.deepEqual({ detail: line!.detail, target: line!.target_player_id, actor: line!.actor_user_id }, { detail: 'lookalike', target: zoe, actor: w.manager.user.id });
    // (the same name in another case is the old refusal, not a look-alike)
    const same = await w.manager.client.post(`/spaces/${w.spaceId}/players`, { name: 'ZOE' });
    expectStatus(same, 409);
    assert.equal(same.json.error, 'conflict');
    // (the Activity, filtered to the roster: the refusal is there, the player it looked like named)
    const trail = (await w.owner.client.get(`/spaces/${w.spaceId}/events?kind=roster`)).json.events;
    const shown = trail.find((e: any) => e.type === 'name_lookalike_refused');
    assert.equal(shown.detail, 'lookalike');
    assert.equal(shown.info?.playerName, 'Zoe');
    assert.equal(JSON.stringify(trail).includes(ZOE_CYRILLIC), false, 'the typed name is never in the trail');
  });

  it('a word mixing alphabets: 400 invalid_input (reason mixed_scripts) on adding and on asking for candidates - recorded; a name in one alphabet is fine', async () => {
    const r = await w.manager.client.post(`/spaces/${w.spaceId}/players`, { name: ZOE_CYRILLIC });
    expectStatus(r, 400);
    assert.deepEqual({ error: r.json.error, field: r.json.field, reason: r.json.reason }, { error: 'invalid_input', field: 'name', reason: 'mixed_scripts' });
    assert.match(r.json.message, /mixes Latin letters with Cyrillic or Greek/);
    const asked = await w.manager.client.post(`/spaces/${w.spaceId}/players/candidates`, { name: `Big ${ZOE_CYRILLIC}` });
    expectStatus(asked, 400);
    assert.equal(asked.json.reason, 'mixed_scripts');
    assert.deepEqual((await refusals()).map((x) => x.detail), ['mixed', 'mixed']);
    assert.equal((await refusals()).every((x) => x.target_player_id === null), true);
    await addPlayer(w.manager.client, w.spaceId, 'Олег');
    await addPlayer(w.manager.client, w.spaceId, 'José Núñez');
    assert.deepEqual(await rosterNames(), ['José Núñez', 'Олег']);
  });

  it('renamed onto a look-alike, or put back on the roster next to one: refused', async () => {
    await addPlayer(w.owner.client, w.spaceId, 'Zoe');
    const bob = await addPlayer(w.owner.client, w.spaceId, 'Bob');
    const renamed = await w.owner.client.post(`/spaces/${w.spaceId}/players/${bob}/update`, { name: 'Z\u043ee' });
    expectStatus(renamed, 409, 'Zоe - one Cyrillic о: said as the look-alike');
    assert.equal(renamed.json.error, 'name_lookalike');
    const mixed = await w.owner.client.post(`/spaces/${w.spaceId}/players/${bob}/update`, { name: '\u0392ob' });
    expectStatus(mixed, 400, 'a Greek capital B');
    assert.equal(mixed.json.reason, 'mixed_scripts');
    // (an old look-alike row - from before this rule - taken off, then put back while Zoe plays here)
    const old = await addPlayer(w.owner.client, w.spaceId, 'Zoey');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${old}/update`, { active: false }), 200);
    await h.db.prepare("UPDATE club_players SET name = ?2, name_key = lower(?2) WHERE player_id = ?1").bind(old, 'Z\u043ee').run();
    const back = await w.owner.client.post(`/spaces/${w.spaceId}/players/${old}/update`, { active: true });
    expectStatus(back, 409, 'put back next to Zoe');
    assert.equal(back.json.like, 'Zoe');
    assert.deepEqual((await refusals()).map((x) => x.detail), ['lookalike', 'mixed', 'lookalike']);
    // (renaming oneself to the same name in another case is fine)
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${bob}/update`, { name: 'BOB' }), 200);
  });

  it("a game starter's new name and a super manager's: refused all the same (a super manager's line says so)", async () => {
    const kim = await person(h, undefined, 'Kim Starter');
    expectStatus(await kim.client.post('/spaces/join', { inviteCode: w.inviteCode }), 200);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${kim.user.id}/role`, { role: 'starter' }), 200);
    await addPlayer(w.owner.client, w.spaceId, 'Zoe');
    expectStatus(await kim.client.post(`/spaces/${w.spaceId}/players`, { name: ZOE_CYRILLIC.toUpperCase() }), 409, "a starter's");
    expectStatus(await w.admin.client.post(`/spaces/${w.spaceId}/players`, { name: ZOE_GREEK }), 409, "a super manager's (Greek capitals)");
    const lines = await refusals();
    assert.deepEqual(lines.map((x) => [x.actor_user_id, x.via_site_manager]), [[kim.user.id, 0], [w.admin.user.id, 1]]);
  });

  it("a member's \"Player name…\" that would put a look-alike on the roster: refused before anything is linked", async () => {
    await addPlayer(w.owner.client, w.spaceId, 'Zoe');
    const r = await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/player`, { playerName: '\u0396\u043e\u0435' });
    expectStatus(r, 409, 'a Greek Ζ and a Cyrillic о and е: no Latin, no mixed word - but a look-alike');
    assert.equal(r.json.error, 'name_lookalike');
    assert.equal(r.json.field, 'playerName');
    const mixed = await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/player`, { playerName: BOB_CYRILLIC });
    expectStatus(mixed, 400);
    assert.equal(mixed.json.reason, 'mixed_scripts');
    // ("Zое" - mixed AND a look-alike: said as the look-alike)
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/player`, { playerName: ZOE_CYRILLIC }), 409);
    assert.deepEqual(await rosterNames(), ['Zoe']);
    assert.deepEqual((await refusals()).map((x) => x.detail), ['lookalike', 'mixed', 'lookalike']);
    // (a name already on the roster - Zoe herself - links as before)
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/player`, { playerName: 'Zoe' }), 200);
  });
});

describe("🔤 a backup's merge", () => {
  async function stagedWith(names: string[]): Promise<{ id: string; keys: Map<string, string> }> {
    const id = (await w.owner.client.post('/imports', { label: 'Old phone', timeZone: 'UTC' })).json.import.id as string;
    const g = (i: number, a: string, b: string) => ({ ts: new Date(Date.UTC(2026, 10, 20, 20, i)).toISOString(), gameType: '8ball', gameLabel: '8-Ball', target: 1, unit: 'rack', winnerNames: [a], opponentNames: [b] });
    expectStatus(await w.owner.client.post(`/imports/${id}/batches`, { gameHistory: names.map((n, i) => g(i, n, 'Bob')) }), 200);
    const s = (await w.owner.client.get(`/imports/${id}`)).json;
    return { id, keys: new Map(s.players.map((p: any) => [p.name, p.key])) };
  }

  it('a new player that looks like a roster name ("Zое" - mixed too: said as the look-alike), or one mixing alphabets: refused on its row; with a name, merged', async () => {
    const zoe = await addPlayer(w.owner.client, w.spaceId, 'Zoe');
    await addPlayer(w.owner.client, w.spaceId, 'Bob');
    const { id, keys } = await stagedWith([ZOE_CYRILLIC]);
    const bob = (await w.owner.client.get(`/imports/${id}`)).json.players.find((p: any) => p.name === 'Bob');
    const players = (zName?: string) => [
      { key: keys.get(ZOE_CYRILLIC), new: true, ...(zName ? { name: zName } : {}) },
      { key: keys.get('Bob'), playerId: bob.candidates[0].playerId },
    ];
    const look = await w.owner.client.post(`/imports/${id}/merge`, { spaceId: w.spaceId, players: players() });
    expectStatus(look, 409, 'a look-alike');
    assert.deepEqual({ error: look.json.error, like: look.json.like, field: look.json.field }, { error: 'name_lookalike', like: 'Zoe', field: 'players[0].name' });
    const greek = await w.owner.client.post(`/imports/${id}/merge`, { spaceId: w.spaceId, players: players(ZOE_GREEK) });
    expectStatus(greek, 409, 'a look-alike in one alphabet');
    const r = await w.owner.client.post(`/imports/${id}/merge`, { spaceId: w.spaceId, players: players(BOB_CYRILLIC + ' Two') });
    expectStatus(r, 400, 'mixed alphabets');
    assert.equal(r.json.reason, 'mixed_scripts');
    assert.equal(r.json.field, 'players[0].name');
    assert.deepEqual((await refusals()).map((x) => [x.detail, x.target_player_id]), [['lookalike', zoe], ['lookalike', zoe], ['mixed', null]]);
    expectStatus(await w.owner.client.post(`/imports/${id}/merge`, { spaceId: w.spaceId, players: players('Zoe B') }), 200, 'with a name of its own');
    assert.deepEqual(await rosterNames(), ['Bob', 'Zoe', 'Zoe B']);
    const kept = await h.db.prepare("SELECT name_skel FROM club_players WHERE space_id = ?1 AND name = 'Zoe B'").bind(w.spaceId).first<{ name_skel: string }>();
    assert.equal(kept?.name_skel, 'zoe b', 'its skeleton written with it');
  });
});

describe('🚩 lookalike_names', () => {
  it('names who tried in the last 30 days - how many of each kind; a super manager aside', async () => {
    await addPlayer(w.owner.client, w.spaceId, 'Zoe');
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/players`, { name: ZOE_GREEK }), 409);
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/players`, { name: BOB_CYRILLIC }), 400);
    expectStatus(await w.admin.client.post(`/spaces/${w.spaceId}/players`, { name: ZOE_GREEK }), 409);
    const row = (await w.admin.client.get('/admin/spaces?deleted=none&limit=100')).json.spaces.find((s: any) => s.id === w.spaceId);
    assert.ok(row.flags.includes('lookalike_names'), JSON.stringify(row.flags));
    const d = row.flagDetails.lookalike_names;
    assert.deepEqual({ count: d.count, lookalike: d.lookalike, mixed: d.mixed, group: d.group }, { count: 2, lookalike: 1, mixed: 1, group: 'roster' });
    assert.deepEqual(d.people.map((p: any) => [p.userId, p.name, p.count]), [[w.manager.user.id, 'Manny Manager', 2]]);
    // (30 days on: gone)
    for (let i = 0; i < 4; i++) {
      h.advance(8 * 24 * 60 * 60 * 1000);
      expectStatus(await w.admin.client.get('/me'), 200);
    }
    const later = (await w.admin.client.get('/admin/spaces?deleted=none&limit=100')).json.spaces.find((s: any) => s.id === w.spaceId);
    assert.equal(later.flags.includes('lookalike_names'), false);
  });
});

describe('👥 Every player finds a name by what it looks like', () => {
  it('"Zo" finds "Zое" - an old row, its skeleton filled at the first search - and "zое" finds Zoe', async () => {
    const zoe = await addPlayer(w.owner.client, w.spaceId, 'Zoe');
    // (an old row, the way the night test left one: put straight into the database, no skeleton)
    const old = '00000000-0000-4000-8000-00000000a8a8';
    await h.db.batch([
      h.db.prepare("INSERT INTO players (id, display_name, name_key, created_at, updated_at) VALUES (?1, ?2, lower(?2), 1, 1)").bind(old, ZOE_CYRILLIC),
      h.db.prepare("INSERT INTO club_players (space_id, player_id, name, name_key, active, added_at, updated_at) VALUES (?1, ?2, ?3, lower(?3), 1, 1, 1)").bind(w.barId, old, ZOE_CYRILLIC),
    ]);
    const found = (await w.admin.client.get('/admin/players?q=Zo')).json.players.map((p: any) => p.playerId).sort();
    assert.deepEqual(found, [old, zoe].sort());
    const skel = await h.db.prepare('SELECT name_skel FROM players WHERE id = ?1').bind(old).first<{ name_skel: string }>();
    assert.equal(skel?.name_skel, 'zoe', 'filled by the search');
    const back = (await w.admin.client.get(`/admin/players?q=${encodeURIComponent('z\u043e\u0435')}`)).json.players.map((p: any) => p.playerId).sort();
    assert.deepEqual(back, [old, zoe].sort(), 'the look-alike typed finds both');
  });

  it('a name changed without its skeleton (a merge, an un-merge) forgets it; the nightly fill writes it again', async () => {
    const bob = await addPlayer(w.owner.client, w.spaceId, 'Bob');
    const skelOf = async () => (await h.db.prepare('SELECT name_skel FROM club_players WHERE player_id = ?1').bind(bob).first<{ name_skel: string | null }>())?.name_skel;
    assert.equal(await skelOf(), 'bob', 'written with the name');
    await h.db.prepare("UPDATE club_players SET name = 'Rob', name_key = 'rob' WHERE player_id = ?1").bind(bob).run();
    assert.equal(await skelOf(), null, 'forgotten: never a stale one');
    assert.equal(await fillNameSkeletons(h.db), 0, 'none left');
    assert.equal(await skelOf(), 'rob');
    // (a rename through the API writes the new one)
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${bob}/update`, { name: 'Robert' }), 200);
    assert.equal(await skelOf(), 'robert');
  });
});

describe('🔤 near players among the candidates', () => {
  it('"BigEd" → Big Ed (this roster), "Marc Andre" → Marc-André (another Club I manage): name matches, marked near, under their own name', async () => {
    const ed = await addPlayer(w.owner.client, w.spaceId, 'Big Ed');
    const marc = await addPlayer(w.owner.client, w.barId, 'Marc-André');
    const r = await w.owner.client.post(`/spaces/${w.spaceId}/players/candidates`, { name: 'BigEd' });
    expectStatus(r, 200);
    const c = r.json.candidates.find((x: any) => x.playerId === ed);
    assert.deepEqual({ name: c.name, match: c.match, near: c.near, here: c.onThisRoster }, { name: 'Big Ed', match: ['name'], near: true, here: true });
    const m = (await w.owner.client.post(`/spaces/${w.spaceId}/players/candidates`, { name: 'marc andre' })).json.candidates;
    assert.deepEqual(m.map((x: any) => [x.playerId, x.name, x.near, x.onThisRoster]), [[marc, 'Marc-André', true, false]]);
    // (the exact name: a name match as before, not near)
    const exact = (await w.owner.client.post(`/spaces/${w.spaceId}/players/candidates`, { name: 'Big Ed' })).json.candidates;
    assert.deepEqual(exact.map((x: any) => [x.playerId, x.near ?? false]), [[ed, false]]);
  });

  it("never from a Club the caller doesn't manage (A6.3's rule)", async () => {
    await addPlayer(w.barOwner.client, w.barId, 'Big Ed');
    // (the manager of the first Club doesn't manage the bar)
    const r = await w.manager.client.post(`/spaces/${w.spaceId}/players/candidates`, { name: 'BigEd' });
    expectStatus(r, 200);
    assert.deepEqual(r.json.candidates, []);
  });
});
