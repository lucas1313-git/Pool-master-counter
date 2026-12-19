// Importing a local backup (docs/clubs-design.md "Importing a local backup"): staged in batches - a temporary Club
// nobody sees as a Club -, the suggestions (each imported player's candidates and automatic match, the Clubs where
// they already play together), the merge into a Club or a new one (original dates, sessions by day, duplicates
// skipped, ratings worked out again), retries, limits, expiry. And super managers: bootstrapped from ADMIN_EMAILS
// with the password-reset proof, named and removed (never the last), audited.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { parseImportBatch } from '../src/club-import.ts';
import { cleanupSpaces } from '../src/space-store.ts';
import type { Harness } from './helpers.ts';
import { addPlayer, assertRatingsReplay, clubWorld, recordOk } from './club-helpers.ts';
import { ADMIN_EMAIL, count, expectStatus, person, siteManagerPerson, spaceHarness } from './space-helpers.ts';

let h: Harness;
beforeEach(() => {
  h = spaceHarness();
});
afterEach(() => {
  h.close();
});

const DAY = 24 * 60 * 60 * 1000;
// (November 18-21: the merge test records one of the backup's games live first - within the 30 days that allows)
const at = (d: number, hour: number, min = 0) => new Date(Date.UTC(2026, 10, d + 15, hour, min)).toISOString();

/** A backup's games as js/app.js keeps them: a winner's log (playerStats) and the live history (state.gameHistory). */
function backup() {
  const g = (ts: string, w: string[], l: string[], extra: Record<string, unknown> = {}) => ({ ts, gameType: '8ball', gameLabel: '8-Ball', target: 1, unit: 'rack', winnerNames: w, opponentNames: l, ...extra });
  return {
    contacts: {
      Luc: { email: 'luc@example.com', phone: '+1 555 010 1234' },
      Bob: { email: 'not an address', phone: 'call me' },
      Dana: { email: 'dana@example.com' },
    },
    playerStats: {
      Luc: {
        name: 'Luc',
        sessions: [
          // 20:00 and 21:00 UTC on Nov 18 - and 02:00 on Nov 19, the same night in Toronto (before 5 a.m.)
          { date: '2026-11-18', games: [{ ...g(at(3, 20), ['Luc'], ['Bob']), result: 'won' }, { ...g(at(3, 21), ['Bob'], ['Luc']), result: 'lost', opponentNames: ['Bob'] }] },
        ],
      },
      Bob: { name: 'Bob', sessions: [{ date: '2026-11-18', games: [{ ...g(at(3, 21), ['Bob'], ['Luc']), result: 'won' }, { ...g(at(3, 20), ['Luc'], ['Bob']), result: 'lost', opponentNames: ['Luc'] }] }] },
    },
    gameHistory: [
      g(at(4, 2), ['luc'], ['Bob', 'Dana'], { scores: { Luc: 5, BOB: 3, Dana: 1, Nobody: 9 } }),
      g(at(4, 23), ['Dana', 'Luc'], ['Bob', 'Eve'], { isTeam: true, rotatingTeams: true }),
      'Luc won 8-Ball', // (an old summary line)
      { ts: 'yesterday', winnerNames: ['Luc'], opponentNames: ['Bob'] },
      g(at(5, 20), ['Luc'], ['Luc']),
    ],
    leagues: [{ format: 'apa9ball', matches: [{ ts: at(6, 20), playerA: 'Luc', playerB: 'Bob', winner: 'Bob', scoreA: 30, scoreB: 45 }] }],
  };
}

describe('parsing a backup', () => {
  it('reads players, contact details that pass the account checks, each game once, pool days in the device\'s time zone', () => {
    const p = parseImportBatch(backup(), Date.UTC(2026, 11, 7), 'America/Toronto');
    assert.deepEqual([...p.players.keys()].sort(), ['bob', 'dana', 'eve', 'luc']);
    assert.deepEqual({ ...p.players.get('luc') }, { key: 'luc', name: 'Luc', email: 'luc@example.com', phone: '+15550101234', games: 0 });
    assert.equal(p.players.get('bob')!.email, null);
    assert.equal(p.players.get('bob')!.phone, null);
    const byTs = new Map(p.games.map((g) => [new Date(g.ts).toISOString(), g]));
    assert.equal(p.games.length, 5, 'two from the logs (once each), two from the history, one league match');
    assert.deepEqual(byTs.get(at(3, 21))!.w, ['bob']);
    assert.equal(byTs.get(at(3, 20))!.day, '2026-11-18');
    assert.equal(byTs.get(at(4, 2))!.day, '2026-11-18', '2 a.m. in Toronto is still the night before');
    assert.deepEqual(byTs.get(at(4, 2))!.scores, { luc: 5, bob: 3, dana: 1 });
    assert.equal(byTs.get(at(4, 23))!.rot, true);
    assert.deepEqual(byTs.get(at(6, 20))!.league, { format: 'apa9ball', scoreA: 30, scoreB: 45 });
    assert.equal(p.skipped, 2, 'a game without a real time, a player against themselves');
  });
});

describe('importing a backup', () => {
  async function staged(w: Awaited<ReturnType<typeof clubWorld>>) {
    const imp = await w.owner.client.post('/imports', { label: 'My old phone', timeZone: 'America/Toronto' });
    expectStatus(imp, 201);
    const id = imp.json.import.id;
    const b = backup();
    // in two parts
    const one = await w.owner.client.post(`/imports/${id}/batches`, { contacts: b.contacts, playerStats: b.playerStats });
    expectStatus(one, 200);
    assert.deepEqual(one.json.added, { games: 2, players: 3 });
    const two = await w.owner.client.post(`/imports/${id}/batches`, { gameHistory: b.gameHistory, leagues: b.leagues, playerStats: b.playerStats });
    expectStatus(two, 200);
    assert.equal(two.json.added.games, 3, 'the logs again add nothing');
    assert.equal(two.json.import.games, 5);
    return id as string;
  }

  it('staged: nobody sees it as a Club, nor anyone else\'s import; the suggestions name the Clubs where they play together', async () => {
    const w = await clubWorld(h);
    // Luc (same email and phone) and Bob (by name) are already at Joe's; Dana nowhere the uploader manages
    const luc = await addPlayer(w.manager.client, w.spaceId, 'Lucas', { email: 'luc@example.com', phone: '+15550101234' });
    const bob = await addPlayer(w.manager.client, w.spaceId, 'Bob');
    const id = await staged(w);
    assert.equal((await w.owner.client.get('/spaces')).json.spaces.length, 2, 'no Club for it');
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM games'), 0);
    for (const other of [w.manager.client, w.outsider.client, w.admin.client]) {
      assert.equal((await other.get(`/imports/${id}`)).status, 404);
      assert.equal((await other.post(`/imports/${id}/batches`, { roster: ['X'] })).status, 404);
      assert.equal((await other.post(`/imports/${id}/merge`, { newClubName: 'Mine now', players: [] })).status, 404);
    }
    const s = await w.owner.client.get(`/imports/${id}`);
    expectStatus(s, 200);
    const byKey = new Map(s.json.players.map((p: any) => [p.key, p]));
    assert.deepEqual((byKey.get('luc') as any).automatic, { playerId: luc, visible: true, askToAdd: false });
    assert.deepEqual((byKey.get('bob') as any).candidates.map((c: any) => [c.playerId, c.match]), [[bob, ['name']]]);
    assert.deepEqual((byKey.get('dana') as any).candidates, []);
    assert.deepEqual(s.json.clubs, [{ id: w.spaceId, name: "Tuesday 8-Ball at Joe's", serial: 'C-000001', matched: 2, of: 4 }]);
  });

  it('merged into one of my Clubs: original dates, sessions by day, mapped players, duplicates skipped, ratings replayed', async () => {
    const w = await clubWorld(h);
    const luc = await addPlayer(w.manager.client, w.spaceId, 'Lucas', { email: 'luc@example.com', phone: '+15550101234' });
    const bob = await addPlayer(w.manager.client, w.spaceId, 'Bob');
    // one of the backup's games was recorded live already (same time, same players - by the owner: a manager's, sent
    // this late, would wait for the owner since 2026-12-09)
    await recordOk(w.owner.client, w.spaceId, { ts: at(3, 20), winners: [luc], losers: [bob] });
    const id = await staged(w);
    // a player I can't see (a Club I don't manage) isn't mine to choose
    const stranger = await person(h);
    const theirs = (await stranger.client.post('/spaces', { name: 'Elsewhere' })).json.space.id;
    const elsewhere = await addPlayer(stranger.client, theirs, 'Stranger');
    const refused = await w.owner.client.post(`/imports/${id}/merge`, {
      spaceId: w.spaceId,
      players: [{ key: 'luc', playerId: elsewhere }, { key: 'bob', playerId: bob }, { key: 'dana', new: true }, { key: 'eve', new: true }],
    });
    assert.equal(refused.status, 400);
    assert.equal(refused.json.field, 'players[0].playerId');
    // everyone with games must be decided
    assert.equal((await w.owner.client.post(`/imports/${id}/merge`, { spaceId: w.spaceId, players: [{ key: 'luc', playerId: luc }] })).json.field, 'players');
    const r = await w.owner.client.post(`/imports/${id}/merge`, {
      spaceId: w.spaceId,
      players: [{ key: 'luc', playerId: luc }, { key: 'bob', playerId: bob }, { key: 'dana', new: true }, { key: 'eve', new: true, name: 'Eve T.' }],
    });
    expectStatus(r, 200);
    assert.deepEqual(
      [r.json.gamesAdded, r.json.duplicatesSkipped, r.json.playersNew, r.json.playersMatched, r.json.newClub, r.json.serial],
      [4, 1, 2, 2, false, 'C-000001'],
    );
    const games = (await w.player.client.get(`/spaces/${w.spaceId}/games?limit=50`)).json.games;
    assert.equal(games.length, 5);
    assert.deepEqual(games.map((g: any) => g.ts).sort(), [at(3, 20), at(3, 21), at(4, 2), at(4, 23), at(6, 20)]);
    const free = games.find((g: any) => g.ts === at(4, 2));
    assert.deepEqual(free.winners.map((p: any) => p.name), ['Lucas'], "a matched player keeps the Club's name for them");
    assert.equal(free.source, 'import');
    assert.equal(free.winners[0].score, 5);
    const sessions = (await w.player.client.get(`/spaces/${w.spaceId}/sessions`)).json.sessions;
    assert.deepEqual(sessions.map((s: any) => [s.day, s.gameCount]).sort(), [['2026-11-18', 3], ['2026-11-19', 1], ['2026-11-21', 1]]);
    const roster = (await w.owner.client.get(`/spaces/${w.spaceId}/players`)).json.players;
    const dana = roster.find((p: any) => p.name === 'Dana');
    assert.deepEqual(dana.contact, { email: 'dana@example.com', phone: null });
    assert.ok(roster.some((p: any) => p.name === 'Eve T.'));
    await assertRatingsReplay(h, 'after the import');
    // done: the staged rows are gone, the summary stays; merging again: 409
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM import_games'), 0);
    assert.equal((await w.owner.client.get('/imports')).json.imports[0].status, 'merged');
    assert.equal((await w.owner.client.post(`/imports/${id}/merge`, { spaceId: w.spaceId, players: [] })).status, 409);
    const ev = await h.db.prepare("SELECT space_id, detail FROM space_events WHERE type = 'import_merged'").first<any>();
    assert.deepEqual({ ...ev }, { space_id: w.spaceId, detail: `import:${id}` });
  });

  it("kept as a new Club only by someone who may create one (CLUB_CREATION \"admins\", 2026-12-08): a player can't", async () => {
    const w = await clubWorld(h);
    (h.config as { clubCreation: string }).clubCreation = 'admins';
    // (2026-12-09, A6.3: only owners and managers start an import at all)
    const refused = await w.player.client.post('/imports', { label: 'My phone' });
    expectStatus(refused, 403);
    assert.equal(refused.json.error, 'forbidden');
    // a manager stages one, then is made a player: no new Club from it
    const imp = await w.manager.client.post('/imports', { label: 'My phone' });
    expectStatus(imp, 201);
    const id = imp.json.import.id;
    const b = backup();
    expectStatus(await w.manager.client.post(`/imports/${id}/batches`, { contacts: b.contacts, playerStats: b.playerStats, gameHistory: b.gameHistory }), 200);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.manager.user.id}/role`, { role: 'player' }), 200);
    const players = ['luc', 'bob', 'dana', 'eve'].map((key) => ({ key, new: true }));
    const r = await w.manager.client.post(`/imports/${id}/merge`, { newClubName: 'My own club', players });
    expectStatus(r, 403);
    assert.equal(r.json.error, 'cannot_create_club');
    // (the Club's owner - an admin - may)
    const own = await staged(w);
    expectStatus(await w.owner.client.post(`/imports/${own}/merge`, { newClubName: 'Old phone club', players }), 200);
  });

  it('kept as a new Club: named, with the next serial, its players new - and the same games again are skipped', async () => {
    const w = await clubWorld(h);
    const id = await staged(w);
    const players = ['luc', 'bob', 'dana', 'eve'].map((key) => ({ key, new: true }));
    const r = await w.owner.client.post(`/imports/${id}/merge`, { newClubName: 'Old phone club', players });
    expectStatus(r, 200);
    assert.equal(r.json.newClub, true);
    assert.equal(r.json.serial, 'C-000003');
    assert.equal(r.json.gamesAdded, 5);
    const club = await w.owner.client.get(`/spaces/${r.json.spaceId}`);
    assert.equal(club.json.space.role, 'owner');
    assert.equal(club.json.space.gameCount, 5);
    // the same backup again, into Joe's (players matched by email+phone where they can be, else new): every game is a duplicate
    const again = await staged(w);
    const s = (await w.owner.client.get(`/imports/${again}`)).json;
    const lucMatch = s.players.find((p: any) => p.key === 'luc').automatic;
    assert.equal(lucMatch.visible, true, 'the new Club is mine: its Luc is visible');
    const r2 = await w.owner.client.post(`/imports/${again}/merge`, { newClubName: 'Twice', players: s.players.map((p: any) => (p.automatic ? { key: p.key, playerId: p.automatic.playerId } : { key: p.key, playerId: p.candidates[0].playerId })) });
    expectStatus(r2, 200);
    assert.equal(r2.json.gamesAdded, 0);
    assert.equal(r2.json.duplicatesSkipped, 5);
    await assertRatingsReplay(h, 'twice');
  });

  it('automatic matches are looked up once per contact pair, within a daily allowance - an import is no way to try pairs at will', async () => {
    h.close();
    h = spaceHarness({ rateLimits: { importMatchUser: { limit: 3, windowMs: DAY } } });
    const w = await clubWorld(h);
    const luc = await addPlayer(w.manager.client, w.spaceId, 'Lucas', { email: 'luc@example.com', phone: '+15550101234' });
    const imp = (await w.owner.client.post('/imports', {})).json.import.id;
    const contacts: Record<string, { email: string; phone: string }> = { Luc: { email: 'luc@example.com', phone: '+15550101234' } };
    for (let i = 0; i < 3; i++) contacts[`Probe ${i}`] = { email: `probe${i}@example.com`, phone: `+1555011${String(i).padStart(4, '0')}` };
    expectStatus(await w.owner.client.post(`/imports/${imp}/batches`, { contacts }), 200);
    // four pairs, an allowance of three: none looked up yet - the candidates (players the uploader sees) still come
    let s = (await w.owner.client.get(`/imports/${imp}`)).json;
    assert.equal(s.players.find((p: any) => p.key === 'luc').automatic, null);
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM import_players WHERE auto_checked = 1'), 0);
    // the next day: all four at once, each once (asking again costs nothing)
    h.advance(DAY + 1000);
    s = (await w.owner.client.get(`/imports/${imp}`)).json;
    assert.equal(s.players.find((p: any) => p.key === 'luc').automatic, null, 'still four > three');
    h.close();
    h = spaceHarness({ rateLimits: { importMatchUser: { limit: 4, windowMs: DAY } } });
    const w2 = await clubWorld(h);
    const luc2 = await addPlayer(w2.manager.client, w2.spaceId, 'Lucas', { email: 'luc@example.com', phone: '+15550101234' });
    const imp2 = (await w2.owner.client.post('/imports', {})).json.import.id;
    expectStatus(await w2.owner.client.post(`/imports/${imp2}/batches`, { contacts }), 200);
    s = (await w2.owner.client.get(`/imports/${imp2}`)).json;
    assert.deepEqual(s.players.find((p: any) => p.key === 'luc').automatic, { playerId: luc2, visible: true, askToAdd: false });
    s = (await w2.owner.client.get(`/imports/${imp2}`)).json;
    assert.deepEqual(s.players.find((p: any) => p.key === 'luc').automatic, { playerId: luc2, visible: true, askToAdd: false }, 'looked up once: no more allowance needed');
    assert.ok(luc);
  });

  it('limits: 3 staged at once, a batch\'s shape checked before parsing, unknown fields refused; staged ones expire after 14 days', async () => {
    const w = await clubWorld(h);
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await w.owner.client.post('/imports', {})).json.import.id);
    assert.equal((await w.owner.client.post('/imports', {})).status, 409);
    assert.equal((await w.owner.client.post('/imports', { timeZone: 'Mars/Olympus' })).status, 400);
    const deep = `{"gameHistory":${'['.repeat(20)}${']'.repeat(20)}}`;
    const r = await w.owner.client.post(`/imports/${ids[0]}/batches`, undefined, { rawBody: deep, headers: { 'content-type': 'application/json' } });
    assert.equal(r.status, 400);
    assert.equal((await w.owner.client.post(`/imports/${ids[0]}/batches`, { state: {} })).json.field, 'state');
    expectStatus(await w.owner.client.post(`/imports/${ids[1]}/discard`, {}), 200);
    assert.equal((await w.owner.client.post(`/imports/${ids[1]}/batches`, { roster: ['A'] })).status, 409);
    h.advance(15 * DAY);
    await cleanupSpaces(h.db, h.now);
    assert.equal((await w.owner.client.get(`/imports/${ids[0]}`)).status, 404);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM imports WHERE status = 'uploading'"), 0);
  });
});

describe('hostile backups (security review 2026-12-07)', () => {
  it('players called "__proto__" or "constructor" and labels like "toString" are plain names: no game type or score read off Object.prototype', async () => {
    const w = await clubWorld(h);
    const imp = (await w.owner.client.post('/imports', { timeZone: 'UTC' })).json.import.id;
    const ts = (d: number) => new Date(h.now - d * DAY).toISOString();
    // (raw text: a JavaScript literal can't hold an own "__proto__" key, a backup's JSON can)
    const raw = JSON.stringify({
      gameHistory: [
        { ts: ts(10), winnerNames: ['__proto__'], opponentNames: ['Bob'], scores: { __proto__x: 5, Bob: 3 }, gameLabel: '__proto__' },
        { ts: ts(11), winnerNames: ['constructor'], opponentNames: ['Bob'], scores: { constructor: 5, Bob: 3 }, gameLabel: 'constructor' },
        { ts: ts(12), winnerNames: ['toString'], opponentNames: ['Bob'], scores: { Bob: 3 }, gameLabel: 'hasOwnProperty' },
      ],
    }).replace('"__proto__x":5', '"__proto__":5');
    expectStatus(await w.owner.client.post(`/imports/${imp}/batches`, undefined, { rawBody: raw, headers: { 'content-type': 'application/json' } }), 200);
    const players = (await w.owner.client.get(`/imports/${imp}`)).json.players.filter((p: any) => p.games > 0).map((p: any) => ({ key: p.key, new: true }));
    expectStatus(await w.owner.client.post(`/imports/${imp}/merge`, { spaceId: w.spaceId, players }), 200);
    const games = (await w.owner.client.get(`/spaces/${w.spaceId}/games`)).json.games;
    assert.equal(games.length, 3);
    for (const g of games) {
      assert.equal(g.gameType, null, JSON.stringify(g));
      for (const p of [...g.winners, ...g.losers]) assert.ok(p.score === null || typeof p.score === 'number', JSON.stringify(p));
    }
    const proto = games.find((g: any) => g.winners[0].name === '__proto__');
    assert.equal(proto.winners[0].score, 5, 'a player called "__proto__" keeps their score');
    const types = (await h.db.prepare("SELECT COUNT(*) AS n FROM games g JOIN game_players gp ON gp.game_id = g.id WHERE typeof(g.game_type) = 'text' OR typeof(gp.score) = 'text'").first<{ n: number }>())!.n;
    assert.equal(types, 0);
  });

  it("a retried merge reuses an earlier attempt's new player only while the uploader may still choose them - never a player a merge in between pointed elsewhere", async () => {
    const w = await clubWorld(h);
    // Victor plays only at the bar, which Joe's manager doesn't manage
    const victor = await addPlayer(w.barOwner.client, w.barId, 'Victor');
    const imp = (await w.manager.client.post('/imports', {})).json.import.id;
    const ts = (d: number) => new Date(h.now - d * DAY).toISOString();
    expectStatus(await w.manager.client.post(`/imports/${imp}/batches`, { gameHistory: [{ ts: ts(5), winnerNames: ['Ann'], opponentNames: ['Bob'] }] }), 200);
    // an earlier attempt's mapping, then pointed at Victor (as a merge of players moves mappings along)
    await h.db.prepare("UPDATE import_players SET mapped_player_id = ?2 WHERE import_id = ?1 AND name_key = 'ann'").bind(imp, victor).run();
    const r = await w.manager.client.post(`/imports/${imp}/merge`, { spaceId: w.spaceId, players: [{ key: 'ann', new: true }, { key: 'bob', new: true }] });
    expectStatus(r, 200);
    assert.equal(r.json.playersNew, 2, 'a new Ann, not Victor');
    const roster = (await w.manager.client.get(`/spaces/${w.spaceId}/players`)).json.players;
    assert.ok(!roster.some((p: any) => p.playerId === victor), "Victor didn't join Joe's roster");
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM club_players WHERE player_id = ?1', victor), 1);
  });

  it('staged bytes are UTF-8 bytes: names in emoji count what they take', async () => {
    const w = await clubWorld(h);
    const imp = (await w.owner.client.post('/imports', {})).json.import.id;
    const name = (i: number) => '𝕏'.repeat(76) + String(i).padStart(4, '0');
    const gameHistory = Array.from({ length: 60 }, (_, i) => ({
      ts: new Date(h.now - 20 * DAY + i * 1000).toISOString(),
      winnerNames: Array.from({ length: 8 }, (_, k) => name(k)),
      opponentNames: Array.from({ length: 8 }, (_, k) => name(8 + k)),
    }));
    const r = await w.owner.client.post(`/imports/${imp}/batches`, { gameHistory });
    expectStatus(r, 200);
    const stored = (await h.db
      .prepare(
        `SELECT (SELECT SUM(length(CAST(data AS BLOB))) FROM import_games WHERE import_id = ?1)
              + (SELECT SUM(length(CAST(name AS BLOB)) + 2 * length(CAST(name_key AS BLOB))) FROM import_players WHERE import_id = ?1) AS n`,
      )
      .bind(imp)
      .first<{ n: number }>())!.n;
    assert.ok(r.json.import.stagedBytes >= stored, `counted ${r.json.import.stagedBytes} for ${stored} bytes of text`);
  });
});

describe('super managers', () => {
  it('the ADMIN_EMAILS account is one once its password was set with "Forgot password"; /me says superManager (and siteManager)', async () => {
    const admin = await siteManagerPerson(h);
    const me = (await admin.client.get('/me')).json.user;
    assert.equal(me.superManager, true);
    assert.equal(me.siteManager, true);
    const list = (await admin.client.get('/admin/super-managers')).json.superManagers;
    assert.deepEqual(list.map((s: any) => [s.email, s.source, s.active]), [[ADMIN_EMAIL, 'env', true]]);
    // can't be removed through the API
    const r = await admin.client.post(`/admin/super-managers/${admin.user.id}/remove`, {});
    assert.equal(r.status, 409);
  });

  it('names another (the same answer for any address), who needs the reset proof too; removes one, never the last; all audited', async () => {
    const admin = await siteManagerPerson(h);
    const named = await person(h, 'deputy@example.com');
    const a = await admin.client.post('/admin/super-managers', { email: 'Deputy@Example.com' });
    const b = await admin.client.post('/admin/super-managers', { email: 'nobody@example.com' });
    expectStatus(a, 202);
    assert.deepEqual(a.json, b.json);
    // named, but its password wasn't set through a reset: not on yet (told how, to that account only)
    const me = (await named.client.get('/me')).json.user;
    assert.equal(me.superManager, false);
    assert.equal(me.superManagerSetup, true);
    assert.equal((await named.client.get('/admin/spaces')).status, 403);
    assert.match((await named.client.get('/admin/spaces')).json.message, /Forgot password/);
    // the reset proof switches it on
    await named.client.post('/password/forgot', { email: 'deputy@example.com' });
    await h.settle();
    const deputy = h.client();
    expectStatus(await deputy.post('/password/reset', { token: h.tokenFromEmail('deputy@example.com', 'reset-password'), password: 'a brand new pass phrase' }), 200);
    assert.equal((await deputy.get('/me')).json.user.superManager, true);
    expectStatus(await deputy.get('/admin/spaces'), 200);
    // a plain account can't name anyone
    const nobody = await person(h);
    assert.equal((await nobody.client.post('/admin/super-managers', { email: 'nobody2@example.com' })).status, 403);
    // the deputy removes themselves - fine (the env one remains)
    expectStatus(await deputy.post(`/admin/super-managers/${named.user.id}/remove`, {}), 200);
    assert.equal((await deputy.get('/me')).json.user.superManager, false);
    const events = (await h.db.prepare("SELECT type, target_user_id FROM space_events WHERE type LIKE 'super_manager_%' ORDER BY id").all<any>()).results;
    assert.deepEqual(events.map((e: any) => [e.type, e.target_user_id]), [['super_manager_named', named.user.id], ['super_manager_removed', named.user.id]]);
  });

  it('never the last: with ADMIN_EMAILS empty, the only named one stays', async () => {
    h.close();
    h = spaceHarness({ env: { ADMIN_EMAILS: '' } });
    const solo = await siteManagerPerson(h, 'solo@example.com');
    await h.db.prepare("INSERT INTO super_managers (user_id, source, named_by, named_at) VALUES (?1, 'named', NULL, ?2)").bind(solo.user.id, h.now).run();
    assert.equal((await solo.client.get('/me')).json.user.superManager, true);
    const r = await solo.client.post(`/admin/super-managers/${solo.user.id}/remove`, {});
    assert.equal(r.status, 409);
    assert.match(r.json.message, /last super manager/);
  });
});
