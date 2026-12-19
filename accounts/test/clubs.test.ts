// Clubs part 2 (docs/clubs-design.md, contract docs/clubs-api.md): serial numbers, one player across Clubs and
// the matching rules (decision 1), rosters, sessions, recording games (never twice), the Club Leaderboard, a
// player's history across Clubs and who sees it (decision 4), head-to-head, merges, the account's own player,
// hand-overs and allowances, and what never leaks: contact details, other Clubs' rows, whether an address exists.
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { applyMigrations, MIGRATIONS_DIR, NodeSqliteDatabase } from '../src/node/sqlite.ts';
import { cleanupSpaces } from '../src/space-store.ts';
import { GAME_PLAYER_ROW_BYTES, GAME_ROW_BYTES } from '../src/club-store.ts';
import { gameWeight, rating } from '../src/rating.ts';
import type { Harness } from './helpers.ts';
import { addPlayer, assertRatingsReplay, clubWorld, nextTs, recordGame, recordOk } from './club-helpers.ts';
import { count, createSpace, expectStatus, handOver, person, roleIn, spaceHarness } from './space-helpers.ts';

let h: Harness;
beforeEach(() => {
  h = spaceHarness();
});
afterEach(() => {
  h.close();
});

const DAY = 24 * 60 * 60 * 1000;

describe('serial numbers', () => {
  it('every new Club gets the next one - C-000001, C-000002 - shown to its members, never used again after a purge', async () => {
    const a = await person(h);
    const one = await createSpace(a.client, 'One');
    const two = await createSpace(a.client, 'Two');
    assert.equal(one.reply.json.space.serial, 'C-000001');
    assert.equal(two.reply.json.space.serial, 'C-000002');
    const listed = (await a.client.get('/spaces')).json.spaces;
    assert.deepEqual(listed.map((s: any) => s.serial).sort(), ['C-000001', 'C-000002']);
    // the second deleted and purged: the next Club is C-000003, not 2 again
    expectStatus(await a.client.post(`/spaces/${two.id}/delete`, {}), 200);
    await cleanupSpaces(h.db, h.now + 31 * DAY);
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM spaces WHERE id = ?1', two.id), 0);
    const three = await createSpace(a.client, 'Three');
    assert.equal(three.reply.json.space.serial, 'C-000003');
    // a refused creation (the allowance) uses no number
    h.close();
    h = spaceHarness({ env: { SPACES_PER_USER: '1' } });
    const b = await person(h);
    await createSpace(b.client, 'Only');
    assert.equal((await b.client.post('/spaces', { name: 'Too many' })).status, 409);
    const c = await person(h);
    assert.equal((await createSpace(c.client, 'Next')).reply.json.space.serial, 'C-000002');
  });

  it('the migration numbers the Clubs already there in the order they were made', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pmc-serial-'));
    try {
      for (const f of readdirSync(MIGRATIONS_DIR).filter((f) => f < '0006')) copyFileSync(join(MIGRATIONS_DIR, f), join(dir, f));
      const db = new NodeSqliteDatabase(':memory:');
      applyMigrations(db, dir);
      db.raw.exec(`INSERT INTO accounts (id, name, plan, created_at, updated_at) VALUES ('a', 'a', 'free', 1, 1);
        INSERT INTO users (id, account_id, email, name, password_hash, role, created_at, updated_at) VALUES ('u', 'a', 'u@example.com', NULL, 'x', 'owner', 1, 1);
        INSERT INTO spaces (id, name, invite_code, created_by, created_at, updated_at) VALUES ('BBBBBBBBBBBBBBBBBBBBBBBB', 'Second', 'CODE2', 'u', 200, 200);
        INSERT INTO spaces (id, name, invite_code, created_by, created_at, updated_at) VALUES ('AAAAAAAAAAAAAAAAAAAAAAAA', 'First', 'CODE1', 'u', 100, 100);
        INSERT INTO spaces (id, name, invite_code, created_by, created_at, updated_at) VALUES ('CCCCCCCCCCCCCCCCCCCCCCCC', 'Third', 'CODE3', 'u', 200, 200);`);
      applyMigrations(db, MIGRATIONS_DIR);
      const rows = db.raw.prepare('SELECT name, serial FROM spaces ORDER BY serial').all().map((r) => [r.name, r.serial]);
      assert.deepEqual(rows, [['First', 1], ['Second', 2], ['Third', 3]]);
      assert.equal((db.raw.prepare("SELECT value FROM counters WHERE name = 'space_serial'").get() as { value: number }).value, 3);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('one player across Clubs (decision 1)', () => {
  it('the email AND the phone matching a player anywhere: the same player, automatically - with their history', async () => {
    const w = await clubWorld(h);
    const luc = await addPlayer(w.owner.client, w.spaceId, 'Luc', { email: 'Luc@Example.com', phone: '+1 (555) 010-1234' });
    const bob = await addPlayer(w.owner.client, w.spaceId, 'Bob');
    await recordOk(w.manager.client, w.spaceId, { winners: [luc], losers: [bob] });
    // at the bar, its owner (who doesn't manage Joe's) adds "Lucky" with the same email and phone (typed differently)
    const r = await w.barOwner.client.post(`/spaces/${w.barId}/players`, { name: 'Lucky', email: ' luc@example.COM ', phone: '+15550101234' });
    expectStatus(r, 200, 'auto');
    assert.equal(r.json.matched, 'auto');
    assert.equal(r.json.player.playerId, luc);
    assert.equal(r.json.player.name, 'Lucky');
    // (2026-12-09, A6.1: Luc plays at Joe's, which the bar's owner doesn't manage - his place waits for Joe's owner's
    // Accept, and shows nothing of him meanwhile: no rating, no contact details)
    assert.equal(r.json.pending, true);
    assert.equal(r.json.player.rating, null);
    assert.equal(r.json.player.contact, undefined);
    expectStatus(await w.owner.client.post(`/players/${luc}/roster-requests/${w.barId}/accept`, {}), 200);
    const accepted = (await w.barOwner.client.get(`/spaces/${w.barId}/players`)).json.players.find((p: any) => p.playerId === luc);
    assert.deepEqual([accepted.pending, accepted.ratingGames], [false, 1]);
    // only the email (or only the phone) matching: a new player - and nothing said about the other one
    const e = await w.barOwner.client.post(`/spaces/${w.barId}/players`, { name: 'Other', email: 'luc@example.com', phone: '+15550109999' });
    expectStatus(e, 201);
    assert.equal(e.json.matched, 'new');
    assert.notEqual(e.json.player.playerId, luc);
    const p = await w.barOwner.client.post(`/spaces/${w.barId}/players`, { name: 'Third', phone: '+15550101234' });
    assert.equal(p.json.matched, 'new');
    // a contradiction (the matched player's linked account has another phone) is no automatic match either
    await assertRatingsReplay(h);
  });

  it('candidates come only from the players the manager may see: no oracle for an address or a number elsewhere', async () => {
    const w = await clubWorld(h);
    await addPlayer(w.owner.client, w.spaceId, 'Secret Sam', { email: 'sam@example.com', phone: '+15550102222' });
    const stranger = await person(h);
    const mine = await createSpace(stranger.client, 'Mine');
    // a manager elsewhere asks about Sam's email, phone and name: by a name, nothing; by an email or a phone, only that
    // such a player exists - "ask to add them?" (2026-12-09, A6.3) - never who, where, their rating or contact details
    for (const [body, match] of [[{ email: 'sam@example.com' }, ['email']], [{ phone: '+15550102222' }, ['phone']], [{ name: 'secret  SAM' }, null], [{ email: 'sam@example.com', phone: '+15550102222' }, ['email', 'phone']]] as const) {
      const r = await stranger.client.post(`/spaces/${mine.id}/players/candidates`, body);
      expectStatus(r, 200);
      assert.deepEqual(r.json.candidates, match ? [{ playerId: null, exists: true, match, automatic: match.length === 2, askToAdd: true }] : [], JSON.stringify(body));
    }
    // Joe's owner sees Sam by each of them (with the contact details), the bar's owner doesn't
    const byName = await w.owner.client.post(`/spaces/${w.barId}/players/candidates`, { name: 'Secret Sam' });
    assert.equal(byName.json.candidates.length, 1);
    assert.deepEqual(byName.json.candidates[0].match, ['name']);
    assert.deepEqual(byName.json.candidates[0].contact, { email: 'sam@example.com', phone: '+15550102222' });
    assert.equal(byName.json.candidates[0].onThisRoster, false);
    const both = await w.owner.client.post(`/spaces/${w.spaceId}/players/candidates`, { email: 'sam@example.com', phone: '+15550102222' });
    assert.equal(both.json.candidates[0].automatic, true);
    assert.deepEqual((await w.barOwner.client.post(`/spaces/${w.barId}/players/candidates`, { name: 'Secret Sam' })).json.candidates, []);
    // the super manager sees everyone
    assert.equal((await w.admin.client.post(`/spaces/${w.barId}/players/candidates`, { email: 'sam@example.com' })).json.candidates.length, 1);
    // a player of the Club can't ask at all
    assert.equal((await w.player.client.post(`/spaces/${w.spaceId}/players/candidates`, { name: 'Sam' })).status, 403);
    // adding a player someone can't see, by id, answers as an unknown player
    const samId = byName.json.candidates[0].playerId;
    const r = await stranger.client.post(`/spaces/${mine.id}/players`, { name: 'Sam', playerId: samId });
    assert.equal(r.status, 404);
    assert.deepEqual(r.json, (await stranger.client.post(`/spaces/${mine.id}/players`, { name: 'Sam', playerId: '00000000-0000-4000-8000-000000000000' })).json);
  });

  it('contact details: managers of the player\'s Clubs and super managers only - never players, never the audit trail', async () => {
    const w = await clubWorld(h);
    const id = await addPlayer(w.owner.client, w.spaceId, 'Cora', { email: 'cora@example.com', phone: '+15550103333' });
    const asManager = (await w.manager.client.get(`/spaces/${w.spaceId}/players`)).json.players.find((p: any) => p.playerId === id);
    assert.deepEqual(asManager.contact, { email: 'cora@example.com', phone: '+15550103333' });
    const asPlayer = await w.player.client.get(`/spaces/${w.spaceId}/players`);
    expectStatus(asPlayer, 200);
    assert.ok(!JSON.stringify(asPlayer.json).includes('cora@example.com') && !JSON.stringify(asPlayer.json).includes('5550103333'));
    assert.equal((await w.player.client.get(`/players/${id}`)).json.player.contact, undefined);
    assert.deepEqual((await w.admin.client.get(`/players/${id}`)).json.player.contact, { email: 'cora@example.com', phone: '+15550103333' });
    const trail = JSON.stringify((await h.db.prepare('SELECT * FROM space_events').all()).results);
    assert.ok(!trail.includes('cora@example.com') && !trail.includes('5550103333') && !trail.includes('Cora'), 'no contact details or names in the trail');
    // only someone who manages every Club Cora is in changes them: Joe's owner can, the manager too (she's only at Joe's)
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/players/${id}/update`, { phone: '+15550104444' }), 200);
    // at the bar too now: the bar's owner doesn't manage Joe's - refused; Joe's owner manages both - fine
    expectStatus(await w.barOwner.client.post(`/spaces/${w.barId}/players`, { name: 'Cora B', email: 'cora@example.com', phone: '+15550104444' }), 200);
    expectStatus(await w.owner.client.post(`/players/${id}/roster-requests/${w.barId}/accept`, {}), 200);
    assert.equal((await w.barOwner.client.post(`/spaces/${w.barId}/players/${id}/update`, { email: 'evil@example.com' })).status, 403);
    assert.equal((await w.manager.client.post(`/spaces/${w.spaceId}/players/${id}/update`, { email: 'evil@example.com' })).status, 403);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${id}/update`, { email: null }), 200);
    // renaming in one Club leaves the other Club's name alone
    expectStatus(await w.barOwner.client.post(`/spaces/${w.barId}/players/${id}/update`, { name: 'Coco' }), 200);
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}/players`)).json.players.find((p: any) => p.playerId === id).name, 'Cora');
  });

  it('one active name per Club (folded as the app folds names); taken off the roster keeps the games', async () => {
    const w = await clubWorld(h);
    const a = await addPlayer(w.owner.client, w.spaceId, 'José');
    const r = await w.owner.client.post(`/spaces/${w.spaceId}/players`, { name: 'JOSÉ ' });
    assert.equal(r.status, 409);
    assert.equal(r.json.field, 'name');
    const b = await addPlayer(w.owner.client, w.spaceId, 'Bea');
    await recordOk(w.manager.client, w.spaceId, { winners: [a], losers: [b] });
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${a}/update`, { active: false }), 200);
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}/players`)).json.players.some((p: any) => p.playerId === a), false);
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}/players?inactive=1`)).json.players.some((p: any) => p.playerId === a), true);
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}/leaderboard`)).json.players.find((p: any) => p.playerId === a).games, 1);
    // the name is free again while they're off the roster
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players`, { name: 'José' }), 201);
  });
});

describe('recording games', () => {
  it('a game is stored once: the same clientId again, or the same time and players (an import), answer the stored one', async () => {
    const w = await clubWorld(h);
    const a = await addPlayer(w.owner.client, w.spaceId, 'A');
    const b = await addPlayer(w.owner.client, w.spaceId, 'B');
    const ts = nextTs();
    const first = await recordGame(w.manager.client, w.spaceId, { ts, winners: [a], losers: [b], clientId: 'dev1:1001' });
    expectStatus(first, 201);
    const retry = await recordGame(w.manager.client, w.spaceId, { ts, winners: [a], losers: [b], clientId: 'dev1:1001' });
    expectStatus(retry, 200);
    assert.equal(retry.json.duplicate, true);
    assert.equal(retry.json.game.id, first.json.game.id);
    const again = await recordGame(w.owner.client, w.spaceId, { ts, winners: [a], losers: [b], clientId: 'dev2:7' });
    assert.equal(again.json.duplicate, true);
    assert.equal(again.json.game.id, first.json.game.id);
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM games'), 1);
    // the same game in another Club: stored once, and the answer doesn't show the other Club's game
    expectStatus(await w.owner.client.post(`/spaces/${w.barId}/players`, { name: 'A', playerId: a }), 200);
    expectStatus(await w.owner.client.post(`/spaces/${w.barId}/players`, { name: 'B', playerId: b }), 200);
    const elsewhere = await recordGame(w.owner.client, w.barId, { ts, winners: [a], losers: [b] });
    expectStatus(elsewhere, 200);
    assert.deepEqual(elsewhere.json, { game: null, duplicate: true });
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}/games?clientId=dev1:1001`)).json.games.length, 1);
  });

  it('checks the record: players on this Club\'s roster (each once), a real time, known fields only', async () => {
    const w = await clubWorld(h);
    const a = await addPlayer(w.owner.client, w.spaceId, 'A');
    const b = await addPlayer(w.owner.client, w.spaceId, 'B');
    const barOnly = await addPlayer(w.barOwner.client, w.barId, 'Z');
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ winners: [a], losers: [barOnly] }, 'losers[0]'],
      [{ winners: [a], losers: [a] }, 'losers'],
      [{ winners: [], losers: [b] }, 'winners'],
      [{ winners: [a], losers: [b], ts: '2026-11-01 20:00' }, 'ts'],
      [{ winners: [a], losers: [b], ts: new Date(h.now + 3 * DAY).toISOString() }, 'ts'],
      // (older than 30 days: with an import - one by one, an old game would make every Club's later games replay)
      [{ winners: [a], losers: [b], ts: new Date(h.now - 31 * DAY).toISOString() }, 'ts'],
      [{ winners: [a], losers: [b], gameType: '<script>' }, 'gameType'],
      [{ winners: [a], losers: [b], unit: 'inches' }, 'unit'],
      [{ winners: [a], losers: [b], weight: 99 }, 'weight'],
      [{ winners: [a], losers: [b], spaceId: w.barId }, 'spaceId'],
      [{ winners: [a], losers: [b], __proto__x: 1 }, '__proto__x'],
      [{ winners: [a], losers: [b], mvpId: barOnly }, 'mvpId'],
      [{ winners: [a], losers: [b], details: { scores: { [barOnly]: 3 } } }, 'details.scores'],
      [{ winners: [a], losers: [b], details: { html: '<b>' } }, 'details.html'],
      [{ winners: [a], losers: [b], details: { tags: ['x'.repeat(41)] } }, 'details.tags[0]'],
      [{ winners: [a], losers: [b], sessionId: '00000000-0000-4000-8000-000000000000' }, 'sessionId'],
      [{ winners: [a], losers: [b], league: { format: 'apa9ball', scoreA: 1 } }, 'league'],
    ];
    for (const [game, field] of cases) {
      const r = await recordGame(w.manager.client, w.spaceId, game as any);
      assert.equal(r.status, 400, `${JSON.stringify(game)}: ${JSON.stringify(r.json)}`);
      assert.equal(r.json.field, field, JSON.stringify(game));
    }
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM games'), 0);
    // a full record lands with everything the Leaderboard and the app keep
    const g = await recordOk(w.manager.client, w.spaceId, {
      winners: [a],
      losers: [b],
      gameType: '9ball',
      gameLabel: '9-Ball',
      unit: 'rack',
      target: 3,
      raceId: 'race-77',
      raceTarget: 5,
      wonRace: true,
      raceCount: 5,
      mvpId: a,
      durationMs: 1_200_000,
      ballsLeftOnTable: 4,
      skunk: true,
      details: { scores: { [a]: 3, [b]: 1 }, raceTally: { [a]: 5, [b]: 2 }, turns: { innings: 9, best: 4, safeties: 1, fouls: 0 }, tags: ['great break'], fixedAfter: true },
      day: '2026-11-01',
    });
    assert.equal(g.gameType, '9ball');
    assert.equal(g.weight, Math.sqrt(3));
    assert.deepEqual(g.details.scores, { [a]: 3, [b]: 1 });
    assert.equal(g.winners[0].score, 3);
    const sessions = (await w.player.client.get(`/spaces/${w.spaceId}/sessions`)).json.sessions;
    assert.deepEqual(sessions.map((s: any) => [s.kind, s.day, s.gameCount]), [['day', '2026-11-01', 1]]);
    // a league match is rated by its racks
    const league = await recordOk(w.manager.client, w.spaceId, { winners: [a], losers: [b], gameType: 'league', league: { format: 'apa9ball', scoreA: 40, scoreB: 22 } });
    assert.equal(league.weight, Math.sqrt(6.2));
    assert.deepEqual(league.league, { format: 'apa9ball', scoreA: 40, scoreB: 22 });
  });

  it('only the owner, managers and super managers record or void; players read; outsiders see nothing', async () => {
    const w = await clubWorld(h);
    const a = await addPlayer(w.owner.client, w.spaceId, 'A');
    const b = await addPlayer(w.owner.client, w.spaceId, 'B');
    assert.equal((await recordGame(w.player.client, w.spaceId, { winners: [a], losers: [b] })).status, 403);
    assert.equal((await recordGame(w.outsider.client, w.spaceId, { winners: [a], losers: [b] })).status, 404);
    const g = await recordOk(w.admin.client, w.spaceId, { winners: [a], losers: [b] });
    expectStatus(await w.player.client.get(`/spaces/${w.spaceId}/games/${g.id}`), 200);
    assert.equal((await w.outsider.client.get(`/spaces/${w.spaceId}/games/${g.id}`)).status, 404);
    // another Club's game through my own Club: 404
    assert.equal((await w.barOwner.client.get(`/spaces/${w.barId}/games/${g.id}`)).status, 404);
    assert.equal((await w.barOwner.client.post(`/spaces/${w.barId}/games/${g.id}/void`, { reason: 'x' })).status, 404);
    assert.equal((await w.player.client.post(`/spaces/${w.spaceId}/games/${g.id}/void`, { reason: 'x' })).status, 403);
    // (2026-12-09: a manager's take-back of a game someone else recorded waits for the owner)
    const asked = await w.manager.client.post(`/spaces/${w.spaceId}/games/${g.id}/void`, { reason: 'wrong winner' });
    expectStatus(asked, 202);
    assert.deepEqual(asked.json, { requested: true, needs: 'owner' });
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/void`, { reason: 'wrong winner' }), 200);
    assert.equal((await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/void`, { reason: 'again' })).status, 409);
    // a voided game: gone for players, there for managers who ask
    assert.equal((await w.player.client.get(`/spaces/${w.spaceId}/games/${g.id}`)).status, 404);
    assert.equal((await w.player.client.get(`/spaces/${w.spaceId}/games?voided=1`)).json.games.length, 0);
    assert.equal((await w.manager.client.get(`/spaces/${w.spaceId}/games?voided=1`)).json.games.length, 1);
    const ev = await h.db.prepare("SELECT detail FROM space_events WHERE type = 'game_voided'").first<{ detail: string }>();
    assert.equal(ev?.detail, `game:${g.id}`);
  });

  it('sessions: a day\'s by itself, others made by managers; their games; another Club\'s session is no session', async () => {
    const w = await clubWorld(h);
    const a = await addPlayer(w.owner.client, w.spaceId, 'A');
    const b = await addPlayer(w.owner.client, w.spaceId, 'B');
    const made = await w.manager.client.post(`/spaces/${w.spaceId}/sessions`, { kind: 'race', label: 'Race to 7 🎱' });
    expectStatus(made, 201);
    assert.equal((await w.player.client.post(`/spaces/${w.spaceId}/sessions`, { kind: 'race' })).status, 403);
    assert.equal((await w.manager.client.post(`/spaces/${w.spaceId}/sessions`, { kind: 'import' })).status, 400);
    assert.equal((await w.manager.client.post(`/spaces/${w.spaceId}/sessions`, { kind: 'day' })).status, 400);
    const sid = made.json.session.id;
    await recordOk(w.manager.client, w.spaceId, { winners: [a], losers: [b], sessionId: sid });
    await recordOk(w.manager.client, w.spaceId, { winners: [b], losers: [a], sessionId: sid });
    const one = await w.player.client.get(`/spaces/${w.spaceId}/sessions/${sid}`);
    expectStatus(one, 200);
    assert.equal(one.json.session.gameCount, 2);
    assert.equal(one.json.games.length, 2);
    // (games of their own session make no empty day session beside it)
    assert.deepEqual((await w.player.client.get(`/spaces/${w.spaceId}/sessions`)).json.sessions.map((s: any) => s.kind), ['race']);
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/sessions/${sid}/update`, { endedAt: h.now }), 200);
    // the bar can't see or use Joe's session
    assert.equal((await w.barOwner.client.get(`/spaces/${w.barId}/sessions/${sid}`)).status, 404);
    const z1 = await addPlayer(w.barOwner.client, w.barId, 'Z1');
    const z2 = await addPlayer(w.barOwner.client, w.barId, 'Z2');
    const r = await recordGame(w.barOwner.client, w.barId, { winners: [z1], losers: [z2], sessionId: sid });
    assert.equal(r.status, 400);
    assert.equal(r.json.field, 'sessionId');
  });
});

describe('the Club Leaderboard (decision 3): its own games, the one rating', () => {
  it('counts only that Club\'s games; the rating is everywhere\'s; the methods\' games come with games=1', async () => {
    const w = await clubWorld(h);
    const luc = await addPlayer(w.owner.client, w.spaceId, 'Luc');
    const bob = await addPlayer(w.owner.client, w.spaceId, 'Bob');
    expectStatus(await w.owner.client.post(`/spaces/${w.barId}/players`, { name: 'Luc', playerId: luc }), 200);
    expectStatus(await w.owner.client.post(`/spaces/${w.barId}/players`, { name: 'Bob', playerId: bob }), 200);
    // the owner's example: on that day, Bob beats Luc at Joe's, Luc beats Bob at the bar
    await recordOk(w.manager.client, w.spaceId, { winners: [bob], losers: [luc], ballsLeftOnTable: 7, skunk: true });
    await recordOk(w.manager.client, w.spaceId, { winners: [bob], losers: [luc], wonRace: true });
    await recordOk(w.owner.client, w.barId, { winners: [luc], losers: [bob] });
    const joe = (await w.player.client.get(`/spaces/${w.spaceId}/leaderboard?games=1`)).json;
    const lb = new Map(joe.players.map((p: any) => [p.playerId, p]));
    const b = lb.get(bob) as any;
    const l = lb.get(luc) as any;
    assert.deepEqual([b.games, b.wins, b.losses, b.racesWon, b.skunkWins, b.avgDominanceRatio], [2, 2, 0, 1, 1, 1]);
    assert.deepEqual([l.games, l.wins, l.losses], [2, 0, 2]);
    assert.equal(b.ratingGames, 3, 'the rating counts every Club');
    assert.equal(b.methodGames.length, 2);
    assert.deepEqual(Object.keys(b.methodGames[0]).sort(), ['names', 'opp', 'ts', 'won']);
    // (the methods' opponents at their Club rating - this Club's games alone)
    assert.equal(b.methodGames[0].opp, l.club.rating);
    const bar = (await w.barOwner.client.get(`/spaces/${w.barId}/leaderboard`)).json.players;
    assert.deepEqual(bar.find((p: any) => p.playerId === luc).games, 1);
    assert.equal(bar.find((p: any) => p.playerId === luc).rating, l.rating);
    assert.equal((await w.outsider.client.get(`/spaces/${w.spaceId}/leaderboard`)).status, 404);
  });

  it("the Club's own rating: the same rules over that Club's games alone, every one before `to`", async () => {
    const w = await clubWorld(h);
    const luc = await addPlayer(w.owner.client, w.spaceId, 'Luc');
    const bob = await addPlayer(w.owner.client, w.spaceId, 'Bob');
    const kim = await addPlayer(w.owner.client, w.spaceId, 'Kim');
    expectStatus(await w.owner.client.post(`/spaces/${w.barId}/players`, { name: 'Luc', playerId: luc }), 200);
    expectStatus(await w.owner.client.post(`/spaces/${w.barId}/players`, { name: 'Bob', playerId: bob }), 200);
    // at Joe's, Bob beats Luc twice and Kim once; at the bar, Luc beats Bob three times
    const day = 24 * 60 * 60 * 1000;
    const at = (n: number) => new Date(h.now - (10 - n) * day).toISOString();
    // (sent days later, by each Club's owner: a manager's would wait for the owner - 2026-12-09)
    await recordOk(w.owner.client, w.spaceId, { winners: [bob], losers: [luc], ts: at(1) });
    await recordOk(w.barOwner.client, w.barId, { winners: [luc], losers: [bob], ts: at(2) });
    await recordOk(w.owner.client, w.spaceId, { winners: [bob], losers: [luc], ts: at(3) });
    await recordOk(w.barOwner.client, w.barId, { winners: [luc], losers: [bob], ts: at(4) });
    await recordOk(w.barOwner.client, w.barId, { winners: [luc], losers: [bob], ts: at(5) });
    await recordOk(w.owner.client, w.spaceId, { winners: [bob], losers: [kim], ts: at(6) });
    const joe = new Map((await w.owner.client.get(`/spaces/${w.spaceId}/leaderboard`)).json.players.map((p: any) => [p.playerId, p])) as Map<string, any>;
    const bar = new Map((await w.owner.client.get(`/spaces/${w.barId}/leaderboard`)).json.players.map((p: any) => [p.playerId, p])) as Map<string, any>;
    // the same games replayed by the app's rules, one Club's alone
    const own = (games: Array<[string, string]>) => {
      const book: any = {};
      games.forEach(([w2, l2], i) => rating.rateGame(book, { ts: at(i), winners: [w2], losers: [l2], team: false, rotating: false, weight: gameWeight('8ball', 1, 'rack') }, { exact: true }));
      return book;
    };
    const joeBook = own([[bob, luc], [bob, luc], [bob, kim]]);
    const barBook = own([[luc, bob], [luc, bob], [luc, bob]]);
    assert.deepEqual([joe.get(bob).club.rating, joe.get(bob).club.ratingGames], [joeBook[bob].rating, 3]);
    assert.deepEqual([joe.get(luc).club.rating, joe.get(luc).club.ratingGames], [joeBook[luc].rating, 2]);
    assert.deepEqual([bar.get(luc).club.rating, bar.get(luc).club.ratingGames], [barBook[luc].rating, 3]);
    assert.ok(joe.get(bob).club.rating > 400 && bar.get(bob).club.rating < 400, "Bob: up at Joe's, down at the bar");
    assert.equal(joe.get(luc).ratingGames, 5, 'the one rating still counts every Club');
    assert.equal(joe.get(bob).club.provisional, true);
    assert.equal(joe.get(bob).club.onboarded, false);
    // (Kim plays only at Joe's - her Club rating still differs from her one rating: there, Bob came with his bar games)
    assert.deepEqual([joe.get(kim).club.rating, joe.get(kim).club.ratingGames], [joeBook[kim].rating, 1]);
    assert.notEqual(joe.get(kim).club.rating, joe.get(kim).rating);
    // ordered by the Club's rating; a period's end leaves out the games after it
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}/leaderboard`)).json.players[0].playerId, bob);
    const early = (await w.owner.client.get(`/spaces/${w.spaceId}/leaderboard?to=${Date.parse(at(2))}`)).json.players.find((p: any) => p.playerId === bob);
    assert.deepEqual([early.club.rating, early.club.ratingGames], [own([[bob, luc]])[bob].rating, 1]);
  });
});

describe('🏛 Every Club: GET /leaderboard - the games of every Club I am in, together', () => {
  it("adds up my Clubs' games (not a Club I'm not in), ranks by the one rating, no `club`", async () => {
    const w = await clubWorld(h);
    const luc = await addPlayer(w.owner.client, w.spaceId, 'Luc');
    const bob = await addPlayer(w.owner.client, w.spaceId, 'Bob');
    const kim = await addPlayer(w.owner.client, w.spaceId, 'Kim');
    expectStatus(await w.owner.client.post(`/spaces/${w.barId}/players`, { name: 'Lucky', playerId: luc }), 200);
    expectStatus(await w.owner.client.post(`/spaces/${w.barId}/players`, { name: 'Bob', playerId: bob }), 200);
    const zed = await addPlayer(w.barOwner.client, w.barId, 'Zed');
    // a Club of the bar's owner the world's owner isn't in, with Luc and Bob on it
    const secret = await createSpace(w.barOwner.client, 'Secret Club');
    expectStatus(await w.barOwner.client.post(`/spaces/${secret.id}/players`, { name: 'Luc', playerId: luc }), 200);
    expectStatus(await w.barOwner.client.post(`/spaces/${secret.id}/players`, { name: 'Bob', playerId: bob }), 200);
    // (they play at Joe's too, which the bar's owner doesn't manage: Joe's owner says yes - 2026-12-09)
    for (const id of [luc, bob]) expectStatus(await w.owner.client.post(`/players/${id}/roster-requests/${secret.id}/accept`, {}), 200);
    await recordOk(w.manager.client, w.spaceId, { winners: [bob], losers: [luc] });
    await recordOk(w.manager.client, w.spaceId, { winners: [bob], losers: [kim], wonRace: true });
    await recordOk(w.owner.client, w.barId, { winners: [luc], losers: [bob] });
    await recordOk(w.owner.client, w.barId, { winners: [luc], losers: [zed], skunk: true });
    await recordOk(w.barOwner.client, secret.id, { winners: [luc], losers: [bob] });
    const every = await w.owner.client.get('/leaderboard?games=1');
    expectStatus(every, 200);
    const lb = new Map(every.json.players.map((p: any) => [p.playerId, p])) as Map<string, any>;
    assert.deepEqual([...lb.keys()].sort(), [luc, bob, kim, zed].sort(), "everyone of Joe's and the bar's, nobody else");
    const l = lb.get(luc);
    assert.deepEqual([l.name, l.games, l.wins, l.losses, l.skunkWins], ['Luc', 3, 2, 1, 1], "Luc: Joe's 0-1, the bar's 2-0 (the secret Club's win left out), his first roster's name");
    assert.deepEqual([lb.get(bob).games, lb.get(bob).wins, lb.get(bob).racesWon], [3, 2, 1]);
    assert.deepEqual([lb.get(kim).games, lb.get(zed).games], [1, 1]);
    assert.equal(l.ratingGames, 4, 'the one rating still counts every Club');
    const joe = (await w.owner.client.get(`/spaces/${w.spaceId}/leaderboard`)).json.players.find((p: any) => p.playerId === luc);
    assert.equal(l.rating, joe.rating);
    assert.ok(every.json.players.every((p: any) => p.club === undefined), 'no Club rating here');
    assert.equal(l.methodGames.length, 3);
    assert.equal(l.methodGames[0].opp, lb.get(bob).rating, "the methods' opponents at the one rating");
    const ratings = every.json.players.map((p: any) => p.rating);
    assert.deepEqual(ratings, [...ratings].sort((a: number, b: number) => b - a), 'ordered by the one rating');
    // a player of Joe's only: Joe's games alone; someone in no Club: nobody
    const pl = new Map((await w.player.client.get('/leaderboard')).json.players.map((p: any) => [p.playerId, p])) as Map<string, any>;
    assert.deepEqual([pl.get(luc).games, pl.has(zed)], [1, false]);
    const none = await w.outsider.client.get('/leaderboard');
    expectStatus(none, 200);
    assert.deepEqual(none.json.players, []);
    assert.equal((await h.client().get('/leaderboard')).status, 401);
  });
});

describe("a player's history across Clubs (decision 4)", () => {
  async function owners(): Promise<{ w: Awaited<ReturnType<typeof clubWorld>>; luc: string; bob: string }> {
    const w = await clubWorld(h);
    const luc = await addPlayer(w.owner.client, w.spaceId, 'Luc', { email: w.player.user.email, phone: '+15550100000' });
    const bob = await addPlayer(w.owner.client, w.spaceId, 'Bob');
    expectStatus(await w.owner.client.post(`/spaces/${w.barId}/players`, { name: 'Luc', playerId: luc }), 200);
    expectStatus(await w.owner.client.post(`/spaces/${w.barId}/players`, { name: 'Bob', playerId: bob }), 200);
    await recordOk(w.manager.client, w.spaceId, { winners: [bob], losers: [luc] });
    await recordOk(w.owner.client, w.barId, { winners: [luc], losers: [bob] });
    return { w, luc, bob };
  }

  it('the player (their account linked from its side) and super managers see every Club; a Club\'s managers only their own Clubs (narrowed 2026-12-07)', async () => {
    const { w, luc } = await owners();
    // the player's account: its confirmed address is the one Joe's owner entered - linked when they look
    const me = await w.player.client.get('/players/me');
    expectStatus(me, 200);
    assert.equal(me.json.player.playerId, luc);
    assert.equal(me.json.player.me, true);
    assert.equal(me.json.player.contact, undefined, 'never their own contact details either');
    assert.deepEqual(me.json.player.clubs.map((c: any) => c.serial).sort(), ['C-000001', 'C-000002']);
    const ev = await h.db.prepare("SELECT target_player_id FROM space_events WHERE type = 'player_account_linked'").first<{ target_player_id: string }>();
    assert.equal(ev?.target_player_id, luc);
    for (const [who, label] of [[w.player.client, 'the player'], [w.admin.client, 'a super manager']] as const) {
      const r = await who.get(`/players/${luc}/history`);
      expectStatus(r, 200, label);
      assert.equal(r.json.scope, 'all', label);
      assert.deepEqual(r.json.games.map((g: any) => [g.club.serial, g.result]), [['C-000002', 'won'], ['C-000001', 'lost']], label);
      assert.deepEqual(r.json.games[0].opponents.map((o: any) => o.name), ['Bob'], label);
      assert.equal(typeof r.json.games[0].rating.delta, 'number', label);
      assert.equal(r.json.games[0].session.kind, 'day', label);
    }
    // a Club's owner and managers: the games of the Clubs they belong to - Joe's manager Joe's, the bar's owner the
    // bar's, Joe's owner (a manager at the bar too) both - and never another Club's name or serial
    for (const [who, label, serials] of [
      [w.manager.client, "Joe's manager", ['C-000001']],
      [w.barOwner.client, "the bar's owner", ['C-000002']],
      [w.owner.client, "Joe's owner, a manager at the bar", ['C-000002', 'C-000001']],
    ] as const) {
      const r = await who.get(`/players/${luc}/history`);
      expectStatus(r, 200, label);
      assert.equal(r.json.scope, 'clubs', label);
      assert.deepEqual(r.json.games.map((g: any) => g.club.serial), serials, label);
      assert.deepEqual(r.json.player.clubs.map((c: any) => c.serial).sort(), [...serials].sort(), label);
      const summary = await who.get(`/players/${luc}`);
      assert.equal(summary.json.scope, 'clubs', label);
      assert.deepEqual(summary.json.player.clubs.map((c: any) => c.serial).sort(), [...serials].sort(), label);
    }
  });

  it("an automatic match is no door to other Clubs: a stranger with the email and the phone sees their own Club's games only - not another Club's name, serial, games, opponents or naming", async () => {
    const { w, luc, bob } = await owners();
    // Joe's owner gave Luc a nickname there; the stranger knows Luc's email and phone and makes a free Club
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${luc}/update`, { name: 'Luc "Two Racks" M.' }), 200);
    await h.db.prepare("UPDATE players SET display_name = 'Luc \"Two Racks\" M.' WHERE id = ?1").bind(luc).run();
    const eve = await person(h);
    const evesClub = await createSpace(eve.client, 'Eve Club');
    const add = await eve.client.post(`/spaces/${evesClub.id}/players`, { name: 'L', email: w.player.user.email.toUpperCase(), phone: '+1 555 010 0000' });
    expectStatus(add, 200);
    assert.equal(add.json.matched, 'auto');
    assert.equal(add.json.player.playerId, luc);
    // (2026-12-09, A6.1: Luc plays in Clubs Eve doesn't manage - he's asked first, and says yes; until then she sees nothing)
    assert.equal(add.json.pending, true);
    assert.equal((await eve.client.get(`/players/${luc}`)).status, 404);
    const asked = (await w.player.client.get('/players/requests')).json.rosterRequests;
    assert.deepEqual(asked.map((q: any) => [q.as, q.clubName, q.playerId]), [['player', 'Eve Club', luc]]);
    expectStatus(await w.player.client.post(`/players/${luc}/roster-requests/${evesClub.id}/accept`, {}), 200);
    const mo = await addPlayer(eve.client, evesClub.id, 'Mo');
    await recordOk(eve.client, evesClub.id, { winners: [luc], losers: [mo] });
    const leaks = (json: unknown) => {
      const text = JSON.stringify(json);
      for (const secret of ["Joe's", 'Bar Club', 'C-000001', 'C-000002', w.spaceId, w.barId, 'Two Racks', 'Bob']) {
        assert.ok(!text.includes(secret), `leaked ${secret}: ${text}`);
      }
    };
    const summary = await eve.client.get(`/players/${luc}`);
    expectStatus(summary, 200);
    assert.equal(summary.json.scope, 'clubs');
    assert.equal(summary.json.player.name, 'L', 'their name in her own Club');
    assert.deepEqual(summary.json.player.clubs.map((c: any) => c.name), ['Eve Club']);
    leaks(summary.json);
    const hist = await eve.client.get(`/players/${luc}/history`);
    expectStatus(hist, 200);
    assert.equal(hist.json.scope, 'clubs');
    assert.deepEqual(hist.json.games.map((g: any) => g.club.name), ['Eve Club']);
    leaks(hist.json);
    const h2h = await eve.client.get(`/players/${luc}/head-to-head/${bob}`);
    expectStatus(h2h, 200);
    assert.deepEqual(h2h.json.totals, { games: 0, wins: 0, losses: 0, together: 0, togetherWins: 0 });
    assert.equal(h2h.json.player.name, 'L');
    leaks(h2h.json);
    const cands = await eve.client.post(`/spaces/${evesClub.id}/players/candidates`, { email: w.player.user.email, name: 'Luc "Two Racks" M.' });
    expectStatus(cands, 200);
    assert.deepEqual(cands.json.candidates.map((x: any) => [x.playerId, x.name, x.match]), [[luc, 'L', ['email']]], 'by her name for them, and no name match on another Club\'s naming');
    leaks(cands.json);
    // the player, though, sees every Club - and so does a super manager
    expectStatus(await w.player.client.get('/players/me'), 200);
    assert.equal((await w.player.client.get(`/players/${luc}/history`)).json.games.length, 3);
    assert.equal((await w.admin.client.get(`/players/${luc}/history`)).json.games.length, 3);
  });

  it('a member with the player role sees their own Club\'s games only; an outsider, nothing (404 as for no player)', async () => {
    const { w, luc } = await owners();
    // a player of the bar only
    const pat = await person(h);
    const barCode = (await w.barOwner.client.get(`/spaces/${w.barId}`)).json.space.inviteCode;
    expectStatus(await pat.client.post('/spaces/join', { inviteCode: barCode }), 200);
    const r = await pat.client.get(`/players/${luc}/history`);
    expectStatus(r, 200);
    assert.equal(r.json.scope, 'clubs');
    assert.deepEqual(r.json.games.map((g: any) => g.club.serial), ['C-000002']);
    assert.deepEqual(r.json.player.clubs.map((c: any) => c.serial), ['C-000002']);
    const h2h = await pat.client.get(`/players/${luc}/head-to-head/${(await w.owner.client.get(`/spaces/${w.spaceId}/players`)).json.players.find((p: any) => p.name === 'Bob').playerId}`);
    assert.deepEqual([h2h.json.totals.games, h2h.json.totals.wins, h2h.json.totals.losses], [1, 1, 0]);
    // the outsider: the same 404 as an unknown player
    const out = await w.outsider.client.get(`/players/${luc}/history`);
    assert.equal(out.status, 404);
    assert.deepEqual(out.json, (await w.outsider.client.get('/players/00000000-0000-4000-8000-000000000000/history')).json);
    assert.equal((await w.outsider.client.get(`/players/${luc}`)).status, 404);
  });

  it('head-to-head: against each other and together, within what the caller sees', async () => {
    const { w, luc, bob } = await owners();
    const r = await w.owner.client.get(`/players/${luc}/head-to-head/${bob}`);
    expectStatus(r, 200);
    assert.deepEqual(r.json.totals, { games: 2, wins: 1, losses: 1, together: 0, togetherWins: 0 });
    assert.equal(r.json.other.name, 'Bob');
    assert.equal(r.json.games.length, 2);
  });
});

describe('merging two players', () => {
  it('a super manager, or the owner of every Club of both (2026-12-09); never two who played each other or two accounts', async () => {
    const w = await clubWorld(h);
    const a = await addPlayer(w.owner.client, w.spaceId, 'Ann');
    const a2 = await addPlayer(w.barOwner.client, w.barId, 'Annie');
    const b = await addPlayer(w.owner.client, w.spaceId, 'Bea');
    const z = await addPlayer(w.barOwner.client, w.barId, 'Zed');
    await recordOk(w.manager.client, w.spaceId, { winners: [a], losers: [b] });
    await recordOk(w.barOwner.client, w.barId, { winners: [a2], losers: [z] });
    // Joe's manager doesn't manage the bar (Annie's Club): Annie is no player they can see - 404
    assert.equal((await w.manager.client.post('/players/merge', { fromPlayerId: a2, intoPlayerId: a })).status, 404);
    // the bar's owner sees Annie, not Ann
    assert.equal((await w.barOwner.client.post('/players/merge', { fromPlayerId: a2, intoPlayerId: a })).status, 404);
    // Joe's owner only manages the bar: not enough any more (test/merge-safety.test.ts)
    const mine = await w.owner.client.post('/players/merge', { fromPlayerId: a2, intoPlayerId: a });
    assert.equal(mine.status, 403);
    assert.equal(mine.json.error, 'owner_only');
    // a super manager: fine
    const r = await w.admin.client.post('/players/merge', { fromPlayerId: a2, intoPlayerId: a });
    expectStatus(r, 200);
    assert.equal(r.json.player.playerId, a);
    assert.equal(r.json.player.ratingGames, 2);
    assert.deepEqual(r.json.player.clubs.map((c: any) => c.playerName).sort(), ['Ann', 'Annie']);
    // the old id leads to the one who stays
    assert.equal((await w.owner.client.get(`/players/${a2}`)).json.player.playerId, a);
    // played each other: never one person
    const m = await w.admin.client.post('/players/merge', { fromPlayerId: b, intoPlayerId: a });
    assert.equal(m.status, 409);
    // (in the Activity of both Clubs, by the merge's journal id - no Club-less event any more)
    const { results: evs } = await h.db.prepare("SELECT target_player_id, detail, space_id FROM space_events WHERE type = 'players_merged' ORDER BY space_id").all<any>();
    assert.deepEqual(evs.map((e: any) => ({ ...e })), [w.spaceId, w.barId].sort().map((space_id) => ({ target_player_id: a, detail: `merge:${r.json.mergeId}`, space_id })));
    await assertRatingsReplay(h, 'merged');
  });
});

describe('the account\'s own player', () => {
  it('never linked by a typed address: the account is offered "Is this you?" (its confirmed address, a phone that doesn\'t contradict) and a manager confirms', async () => {
    const w = await clubWorld(h);
    // a manager enters someone else's address for a player (with a phone that contradicts the account's): nothing
    const p = await addPlayer(w.owner.client, w.spaceId, 'Pat', { email: w.player.user.email, phone: '+15559999999' });
    // (the player's account phone is +15550100000: contradicting - no link, not even a suggestion)
    assert.deepEqual((await w.player.client.get('/players/me')).json, { player: null, suggestion: null });
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${p}/update`, { phone: null }), 200);
    // (2026-12-09, A5.3: offered, never linked by itself)
    const offered = (await w.player.client.get('/players/me')).json;
    assert.equal(offered.player, null);
    assert.equal(offered.suggestion.playerId, p);
    expectStatus(await w.player.client.post(`/players/${p}/claim`, {}), 202);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${p}/link-requests/${w.player.user.id}/confirm`, {}), 200);
    assert.equal((await w.player.client.get('/players/me')).json.player.playerId, p);
    assert.equal((await w.owner.client.get('/players/me')).json.player, null);
    // the super manager can take a wrong link back
    assert.equal((await w.owner.client.post(`/players/${p}/unlink`, {})).status, 403);
    expectStatus(await w.admin.client.post(`/players/${p}/unlink`, {}), 200);
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM players WHERE user_id IS NOT NULL'), 0);
  });
});

describe('hand-overs wait for the new owner; allowances count what one made', () => {
  it('the offer changes nothing until accepted; declined or cancelled it goes; a stranger can\'t be handed a Club', async () => {
    const w = await clubWorld(h);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/transfer`, { userId: w.player.user.id }), 202);
    assert.equal(await roleIn(h, w.spaceId, w.owner.user.id), 'owner');
    const waiting = (await w.player.client.get('/spaces/handovers')).json.handovers;
    assert.deepEqual(waiting.map((x: any) => [x.spaceId, x.serial]), [[w.spaceId, 'C-000001']]);
    assert.equal((await w.manager.client.post(`/spaces/${w.spaceId}/transfer/accept`, {})).status, 404);
    expectStatus(await w.player.client.post(`/spaces/${w.spaceId}/transfer/decline`, {}), 200);
    assert.equal((await w.player.client.post(`/spaces/${w.spaceId}/transfer/accept`, {})).status, 404);
    // a new offer, taken back by the owner
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/transfer`, { userId: w.manager.user.id }), 202);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/transfer/cancel`, {}), 200);
    assert.equal((await w.manager.client.post(`/spaces/${w.spaceId}/transfer/accept`, {})).status, 404);
    // offered, then removed: the offer is dead
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/transfer`, { userId: w.player.user.id }), 202);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/remove`, {}), 204);
    assert.equal((await w.player.client.post(`/spaces/${w.spaceId}/transfer/accept`, {})).status, 404);
    assert.equal(await roleIn(h, w.spaceId, w.owner.user.id), 'owner');
    // expired after 14 days
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/transfer`, { userId: w.manager.user.id }), 202);
    h.advance(15 * DAY);
    assert.equal((await w.manager.client.post(`/spaces/${w.spaceId}/transfer/accept`, {})).status, 404);
    const types = (await h.db.prepare("SELECT type FROM space_events WHERE type LIKE 'handover_%' ORDER BY id").all<{ type: string }>()).results.map((r) => r.type);
    assert.deepEqual(types, ['handover_offered', 'handover_declined', 'handover_offered', 'handover_cancelled', 'handover_offered', 'handover_offered']);
  });

  it("a deleted Club counts against whoever made it, not whoever was handed it", async () => {
    h.close();
    h = spaceHarness({ env: { SPACES_PER_USER: '2' } });
    const w = await clubWorld(h);
    // the bar's owner: one live Club. The world's owner hands Joe's to them; they delete it: not theirs to count
    const code = (await w.owner.client.get(`/spaces/${w.spaceId}`)).json.space.inviteCode;
    expectStatus(await w.barOwner.client.post('/spaces/join', { inviteCode: code }), 200);
    await handOver(w.owner.client, w.barOwner, w.spaceId);
    expectStatus(await w.barOwner.client.post(`/spaces/${w.spaceId}/delete`, {}), 200);
    // the bar's owner may still make a second Club; the world's owner (who made Joe's) is at 1 + 1 deleted = 2
    expectStatus(await w.barOwner.client.post('/spaces', { name: 'Second bar' }), 201);
    assert.equal((await w.owner.client.post('/spaces', { name: 'Again' })).status, 201);
    assert.equal((await w.owner.client.post('/spaces', { name: 'Too many' })).status, 409);
  });
});

describe('storage', () => {
  it('a game counts against the database at least what its rows take on disk', async () => {
    h.close();
    h = spaceHarness({ rateLimits: { clubGameUser: { limit: 100_000, windowMs: 60_000 }, clubGameIp: { limit: 100_000, windowMs: 60_000 } } });
    const w = await clubWorld(h);
    const ids: string[] = [];
    for (const n of ['A', 'B', 'C', 'D']) ids.push(await addPlayer(w.owner.client, w.spaceId, n));
    const pages = () => (h.db.raw.prepare('PRAGMA page_count').get() as { page_count: number }).page_count * (h.db.raw.prepare('PRAGMA page_size').get() as { page_size: number }).page_size;
    const before = pages();
    // (games of the pool day they're sent on, as a scoreboard sends them - from 5 a.m. UTC: since 2026-12-09 one dated
    // before it is a line of each of its players' "Changes to my record" too, src/record-changes.ts)
    nextTs(Date.UTC(2026, 11, 6, 5, 0));
    for (let i = 0; i < 400; i++) await recordOk(w.manager.client, w.spaceId, { winners: [ids[i % 4]!], losers: [ids[(i + 1) % 4]!], gameLabel: '8-Ball' });
    const grown = pages() - before;
    const counted = (await h.db.prepare('SELECT games_bytes FROM spaces WHERE id = ?1').bind(w.spaceId).first<{ games_bytes: number }>())!.games_bytes;
    assert.ok(counted >= grown, `counted ${counted} for ${grown} bytes of pages (per game: ${GAME_ROW_BYTES} + ${GAME_PLAYER_ROW_BYTES}/player)`);
    assert.equal((await w.player.client.get(`/spaces/${w.spaceId}`)).json.space.gameCount, 400);
  });
});

describe('storage at its worst (security review 2026-12-07)', () => {
  const BIG = { limit: 1_000_000, windowMs: 60_000 };
  const pagesOf = (hh: Harness) =>
    (hh.db.raw.prepare('PRAGMA page_count').get() as { page_count: number }).page_count * (hh.db.raw.prepare('PRAGMA page_size').get() as { page_size: number }).page_size;

  it('16 against 16 with 80-character emoji names, an emoji label and big details: counted at least what the pages grow by', async () => {
    h.close();
    h = spaceHarness({ rateLimits: { clubGameUser: BIG, clubGameIp: BIG, clubPlayerAddUser: BIG, clubPlayerAddIp: BIG } });
    const w = await clubWorld(h);
    const ids: string[] = [];
    for (let i = 0; i < 34; i++) ids.push(await addPlayer(w.owner.client, w.spaceId, '𝕏'.repeat(76) + String(i).padStart(4, '0')));
    const before = pagesOf(h);
    // (games of the pool day they're sent on - see 'storage' above)
    nextTs(Date.UTC(2026, 11, 6, 5, 0));
    const details = { tags: Array.from({ length: 6 }, () => '𝕏'.repeat(40)), teamCredit: '𝕏'.repeat(80) };
    for (let i = 0; i < 60; i++) {
      const all = [...ids.slice(i % 34), ...ids.slice(0, i % 34)];
      await recordOk(w.manager.client, w.spaceId, { winners: all.slice(0, 16), losers: all.slice(16, 32), gameLabel: '𝕏'.repeat(80), details });
    }
    // and one-on-one games with ~1.4 KB of details: a row that fills its page badly
    for (let i = 0; i < 200; i++) await recordOk(w.manager.client, w.spaceId, { winners: [ids[i % 34]!], losers: [ids[(i + 1) % 34]!], details });
    const grown = pagesOf(h) - before;
    const counted = (await h.db.prepare('SELECT games_bytes FROM spaces WHERE id = ?1').bind(w.spaceId).first<{ games_bytes: number }>())!.games_bytes;
    assert.ok(counted >= grown, `counted ${counted} for ${grown} bytes of pages`);
  });

  it("a Club's games have SPACE_QUOTA_BYTES of room besides its documents: then 413 quota_exceeded, nothing stored", async () => {
    h.close();
    h = spaceHarness({ env: { SPACE_QUOTA_BYTES: '20000' }, rateLimits: { clubGameUser: BIG, clubGameIp: BIG } });
    const w = await clubWorld(h);
    const a = await addPlayer(w.owner.client, w.spaceId, 'A');
    const b = await addPlayer(w.owner.client, w.spaceId, 'B');
    let refused: Awaited<ReturnType<typeof recordGame>> | null = null;
    for (let i = 0; i < 40 && !refused; i++) {
      const r = await recordGame(w.manager.client, w.spaceId, { winners: [a], losers: [b] });
      if (r.status !== 201) refused = r;
    }
    assert.ok(refused, 'refused at some point');
    expectStatus(refused, 413);
    assert.equal(refused.json.error, 'quota_exceeded');
    assert.equal(refused.json.quotaBytes, 20000);
    const space = (await w.owner.client.get(`/spaces/${w.spaceId}`)).json.space;
    assert.ok(space.gamesBytes <= 20000 && space.gamesBytes + refused.json.adding > 20000, JSON.stringify(space));
    assert.equal(space.gameCount, (await w.owner.client.get(`/spaces/${w.spaceId}/games?limit=200`)).json.games.length);
  });
});

describe('a shared player whose other Club waits for its purge (security review 2026-12-07)', () => {
  it("a manager of their only live Club can't change their contact details, nor merge them, while the deleted one can still come back", async () => {
    const w = await clubWorld(h);
    // Victor plays at Joe's (the world's Club) and at Eve's: Eve knew his email and phone
    const victor = await addPlayer(w.owner.client, w.spaceId, 'Victor', { email: 'victor@example.com', phone: '+15550001111' });
    const eve = await person(h, 'eve@example.com');
    const evesClub = await createSpace(eve.client, 'Eve');
    const add = await eve.client.post(`/spaces/${evesClub.id}/players`, { name: 'V', email: 'victor@example.com', phone: '+15550001111' });
    assert.equal(add.json.player.playerId, victor);
    // (2026-12-09: Joe's owner lets him join Eve's roster)
    expectStatus(await w.owner.client.post(`/players/${victor}/roster-requests/${evesClub.id}/accept`, {}), 200);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/delete`, {}), 200);
    // Joe's waits for its purge: Eve now manages Victor's only live Club - still not enough
    const edit = await eve.client.post(`/spaces/${evesClub.id}/players/${victor}/update`, { email: 'eve@example.com', phone: null });
    assert.equal(edit.status, 403, JSON.stringify(edit.json));
    const mine = await addPlayer(eve.client, evesClub.id, 'Mine');
    assert.equal((await eve.client.post('/players/merge', { fromPlayerId: mine, intoPlayerId: victor })).status, 403);
    // so signing in with her own address links nothing of his
    assert.equal((await eve.client.get('/players/me')).json.player, null);
    // a super manager still can
    expectStatus(await w.admin.client.post(`/spaces/${evesClub.id}/players/${victor}/update`, { phone: '+15550002222' }), 200);
  });
});
