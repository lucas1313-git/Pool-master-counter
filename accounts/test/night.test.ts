// 🌙 The end of the evening (2026-12-09, the signed-in night test: "the evening never ended" - End night closed
// nothing, the server never emailed results, players were never told when their record changed; the owner's B3, D1,
// D2, D3, D4 - src/nights.ts, src/night-routes.ts, src/record-changes.ts):
//   * 🌙 Close the night (and reopening it, with why); the 5 a.m. boundary in the night's own time zone; each linked
//     player's "Your night at Club № ..." once, numbers only, unless turned off;
//   * 📧 the night's results to the Club's players who get them (🔔 report), a copy to me, once in 10 minutes;
//   * ✏️ Change winner… at once or asked for; what changed after a night closed, listed with why;
//   * "Changes to my record": every kind, seen, "🚩 This is wrong" (the super admin's flag), the daily digest;
//   * my nights and the 👤 menu's notices; my emails; 🔔 report set by a manager or by the player herself.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { closeNights, nightSweep, poolDayEndMs, poolDayStartMs } from '../src/nights.ts';
import type { Client, Harness } from './helpers.ts';
import { addPlayer, assertRatingsReplay, nextTs, recordOk } from './club-helpers.ts';
import { count, expectStatus, joinVia, person, spaceHarness, world, type Person, type World } from './space-helpers.ts';

let h: Harness;
const BIG = { limit: 100_000, windowMs: 60_000 };
beforeEach(() => {
  h = spaceHarness({ rateLimits: { clubGameUser: BIG, clubGameIp: BIG, clubPlayerAddUser: BIG, clubPlayerAddIp: BIG, spaceManageUser: BIG } });
  // (games from 6 a.m. UTC, a minute apart: the harness's pool day, 2026-12-06 - never late, never back-dated)
  nextTs(Date.UTC(2026, 11, 6, 6, 0));
});
afterEach(() => {
  h.close();
});

const MIN = 60_000;
const HOUR = 60 * MIN;
const iso = (ms: number) => new Date(ms).toISOString();
/** Names typed by people in this file's world - none may ever be in an email. */
const TYPED = ['Ana', 'Bo', 'Pat', 'Nora', 'Manny', 'Olive', 'Stella', "Joe's", 'Tuesday', 'too many beers', 'wrong table'];

interface NightWorld extends World {
  starter: Person;
  nora: Person;
  /** roster players: Pat (Pat Player's account), Olive (the owner's), Manny (the manager's), Nora (an account that isn't a member), Ana and Bo (no account) */
  pat: string;
  olive: string;
  manny: string;
  noraP: string;
  ana: string;
  bo: string;
}

async function nightWorld(): Promise<NightWorld> {
  const w = await world(h);
  const starter = await person(h, undefined, 'Stella Starter');
  await joinVia(w.owner.client, starter.client, w.spaceId, w.inviteCode);
  expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${starter.user.id}/role`, { role: 'starter' }), 200, 'make a game starter');
  // (a member's own address: linked at once - B5.1)
  const pat = await addPlayer(w.owner.client, w.spaceId, 'Pat', { email: w.player.user.email });
  const olive = await addPlayer(w.owner.client, w.spaceId, 'Olive', { email: w.owner.user.email });
  const manny = await addPlayer(w.owner.client, w.spaceId, 'Manny', { email: w.manager.user.email });
  // (Nora isn't a member: she asks, a manager confirms - A5.3)
  const nora = await person(h, undefined, 'Nora Nomember');
  const noraP = await addPlayer(w.owner.client, w.spaceId, 'Nora', { email: nora.user.email });
  const sg = (await nora.client.get('/players/me')).json.suggestion;
  assert.equal(sg.playerId, noraP);
  expectStatus(await nora.client.post(`/players/${noraP}/claim`, {}), 202, 'claim');
  expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/players/${noraP}/link-requests/${nora.user.id}/confirm`, {}), 200, 'confirm the link');
  const ana = await addPlayer(w.owner.client, w.spaceId, 'Ana');
  const bo = await addPlayer(w.owner.client, w.spaceId, 'Bo');
  return { ...w, starter, nora, pat, olive, manny, noraP, ana, bo };
}

function mails(kind: string, to?: string) {
  return h.outbox.messages.filter((m) => m.kind === kind && (to === undefined || m.to === to.toLowerCase()));
}
function noNames(text: string) {
  for (const n of TYPED) assert.ok(!text.includes(n), `"${n}" is in an email: ${text}`);
}
async function events(by: Client, spaceId: string, type: string): Promise<any[]> {
  const r = await by.get(`/spaces/${spaceId}/events?limit=100`);
  expectStatus(r, 200, 'events');
  return r.json.events.filter((e: any) => e.type === type);
}
const close = (by: Client, spaceId: string, sessionId: string, extra: Record<string, unknown> = {}) =>
  by.post(`/spaces/${spaceId}/sessions/${sessionId}/update`, { endedAt: h.now, ...extra });

describe('🌙 Close the night (D1.1, D3.2)', () => {
  it("ends the Club's night; each linked player who played gets “Your night at Club № …” once - numbers only; reopening says why", async () => {
    const w = await nightWorld();
    const g1 = await recordOk(w.manager.client, w.spaceId, { winners: [w.pat], losers: [w.ana] });
    await recordOk(w.manager.client, w.spaceId, { winners: [w.pat], losers: [w.ana] });
    await recordOk(w.manager.client, w.spaceId, { winners: [w.ana], losers: [w.pat] });
    const sid = g1.sessionId;
    // (a player can't close it; a game starter can - a day's night is theirs to run)
    assert.equal((await close(w.player.client, w.spaceId, sid)).status, 403);
    const r = await close(w.starter.client, w.spaceId, sid);
    expectStatus(r, 200, 'close');
    assert.equal(r.json.session.endedAt, h.now);
    await h.settle();
    const sent = mails('night-player');
    assert.deepEqual(sent.map((m) => m.to), [w.player.user.email.toLowerCase()], 'Pat only: Ana has no account, the others didn’t play');
    assert.match(sent[0]!.subject, /Your night at Club № C-000001/);
    assert.match(sent[0]!.text, /Club № C-000001 \(2026-12-06\): 3 games, 2 won - 1 lost, rating 400 → \d+/);
    assert.match(sent[0]!.text, /\/account#last-night/);
    assert.match(sent[0]!.text, /\/account#emails/);
    noNames(sent[0]!.text);
    noNames(sent[0]!.html);
    const closed = await events(w.owner.client, w.spaceId, 'session_closed');
    assert.deepEqual([closed[0].detail, closed[0].info.day, closed[0].info.auto], [`session:${sid}`, '2026-12-06', false]);
    // reopening needs a reason; it's kept with the night's later changes (who: for the Club's admins only)
    const bare = await w.manager.client.post(`/spaces/${w.spaceId}/sessions/${sid}/update`, { endedAt: null });
    assert.equal(bare.status, 400);
    assert.equal(bare.json.field, 'reason');
    h.advance(MIN);
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/sessions/${sid}/update`, { endedAt: null, reason: 'wrong table' }), 200, 'reopen');
    const night = (await w.owner.client.get(`/spaces/${w.spaceId}/sessions/${sid}/night`)).json;
    assert.deepEqual(night.changes.map((x: any) => [x.kind, x.reason, x.by.name]), [['reopened', 'wrong table', 'Manny Manager']]);
    assert.equal((await w.player.client.get(`/spaces/${w.spaceId}/sessions/${sid}/night`)).json.changes[0].by, null);
    assert.equal((await events(w.owner.client, w.spaceId, 'session_reopened'))[0].info.reason, 'wrong table');
    // closed again: no second email - once a night
    h.advance(MIN);
    expectStatus(await close(w.owner.client, w.spaceId, sid), 200);
    await h.settle();
    assert.equal(mails('night-player').length, 1);
    assert.equal((await w.outsider.client.get(`/spaces/${w.spaceId}/sessions/${sid}/night`)).status, 404);
  });

  it('after it closed: a game sent into it, a take-back, a put-back (which now needs a reason) - each listed with why', async () => {
    const w = await nightWorld();
    const g = await recordOk(w.owner.client, w.spaceId, { winners: [w.ana], losers: [w.bo] });
    const sid = g.sessionId;
    expectStatus(await close(w.owner.client, w.spaceId, sid), 200);
    h.advance(MIN);
    const late = await recordOk(w.manager.client, w.spaceId, { winners: [w.bo], losers: [w.ana], day: '2026-12-06' });
    assert.equal(late.sessionId, sid);
    h.advance(MIN);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/void`, { reason: 'too many beers' }), 200);
    h.advance(MIN);
    const noWhy = await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/restore`, {});
    assert.equal(noWhy.status, 400);
    assert.equal(noWhy.json.field, 'reason');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/restore`, { reason: 'it was right' }), 200);
    const night = (await w.manager.client.get(`/spaces/${w.spaceId}/sessions/${sid}/night`)).json;
    assert.deepEqual(
      night.changes.map((x: any) => [x.kind, x.reason, x.gameId, x.by.name]),
      [
        ['restored', 'it was right', g.id, 'Olive Owner'],
        ['voided', 'too many beers', g.id, 'Olive Owner'],
        ['added', null, late.id, 'Manny Manager'],
      ],
    );
    // (an open night's changes are nobody's business here)
    const other = await recordOk(w.owner.client, w.spaceId, { winners: [w.ana], losers: [w.bo], day: '2026-12-05', ts: iso(Date.UTC(2026, 11, 6, 3, 0)) });
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${other.id}/restore`, {}), 409, 'not taken back');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${other.id}/void`, { reason: 'test' }), 200);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${other.id}/restore`, {}), 200, 'an open night: no reason needed');
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}/sessions/${other.sessionId}/night`)).json.changes.length, 0);
  });

  it('the night as the server counted it: games, wins, losses, races won, rating before → after, best streak - names on the roster now', async () => {
    const w = await nightWorld();
    const results = [true, true, false, true, true, true];
    let sid = '';
    for (const [i, won] of results.entries()) {
      const g = await recordOk(w.manager.client, w.spaceId, { winners: [won ? w.pat : w.bo], losers: [won ? w.bo : w.pat], ...(i === 5 ? { raceId: 'r1', raceTarget: 5, wonRace: true } : {}) });
      sid = g.sessionId;
    }
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${w.bo}/update`, { name: 'Bobby' }), 200, 'renamed');
    const night = (await w.player.client.get(`/spaces/${w.spaceId}/sessions/${sid}/night`)).json;
    assert.equal(night.games, 6);
    const rating = (await w.player.client.get('/players/me')).json.player.rating;
    assert.deepEqual(
      night.players.map((p: any) => [p.name, p.games, p.wins, p.losses, p.racesWon, p.ratingBefore, p.bestStreak]),
      [
        ['Pat', 6, 5, 1, 1, 400, 3],
        ['Bobby', 6, 1, 5, 0, 400, 1],
      ],
    );
    assert.equal(night.players[0].ratingAfter, rating);
    assert.equal(night.recipients, null, 'a player sees no count of recipients');
    assert.equal(night.recipientNames, null, '...nor their names');
    assert.equal(night.emailed, null);
    // 🌙 my nights and the 👤 menu's notices
    const mine = (await w.player.client.get('/players/me/nights')).json;
    assert.equal(mine.player.playerId, w.pat);
    const n = mine.nights[0];
    assert.deepEqual([n.sessionId, n.club.serial, n.day, n.games, n.wins, n.losses, n.racesWon, n.ratingBefore, n.ratingAfter, n.bestStreak], [sid, 'C-000001', '2026-12-06', 6, 5, 1, 1, 400, rating, 3]);
    assert.deepEqual(n.list.map((x: any) => [x.won, x.opponents]), results.map((won) => [won, ['Bobby']]));
    const notices = (await w.player.client.get('/players/me/notices')).json;
    assert.equal(notices.lastNight.sessionId, sid);
    assert.equal(notices.lastNight.list, undefined);
    assert.deepEqual((await w.outsider.client.get('/players/me/nights')).json, { player: null, nights: [] });
    assert.deepEqual((await w.outsider.client.get('/players/me/notices')).json, { unseenChanges: 0, lastNight: null });
  });
});

describe('🌙 the 5 a.m. boundary (D3.2)', () => {
  it("closes a night at 5 a.m. in its own time zone - Toronto's at 10:00 UTC - and emails its players once; an old night closes silently", async () => {
    const w = await nightWorld();
    h.now = Date.UTC(2026, 11, 6, 23, 30); // 6:30 p.m. in Toronto
    const g = await recordOk(w.manager.client, w.spaceId, { ts: iso(Date.UTC(2026, 11, 6, 23, 0)), day: '2026-12-06', timeZone: 'America/Toronto', winners: [w.pat], losers: [w.noraP] });
    const old = await recordOk(w.owner.client, w.spaceId, { ts: iso(Date.UTC(2026, 10, 20, 20, 0)), day: '2026-11-20', winners: [w.pat], losers: [w.ana] });
    h.now = Date.UTC(2026, 11, 7, 9, 59); // 4:59 a.m. in Toronto - still that night
    let closed = await closeNights(h.db, h.now);
    assert.deepEqual(closed.map((x) => x.sessionId), [old.sessionId], 'only the old one');
    assert.equal(closed[0]!.queued, 0, 'no email for a night weeks old');
    h.now = Date.UTC(2026, 11, 7, 10, 1);
    await nightSweep(h.db, h.config, h.outbox, h.now);
    const s = (await w.owner.client.get(`/spaces/${w.spaceId}/sessions/${g.sessionId}`)).json.session;
    assert.equal(s.endedAt, Date.UTC(2026, 11, 7, 10, 0), "Toronto's 5 a.m.");
    assert.deepEqual(mails('night-player').map((m) => m.to).sort(), [w.player.user.email, w.nora.user.email].map((e) => e.toLowerCase()).sort());
    for (const m of mails('night-player')) noNames(m.text);
    const ev = (await events(w.owner.client, w.spaceId, 'session_closed')).find((e) => e.detail.startsWith(`session:${g.sessionId}`));
    assert.deepEqual([ev.actor, ev.info.auto], [null, true]);
    // the next sweep: nothing again
    h.advance(HOUR);
    closed = await closeNights(h.db, h.now);
    assert.equal(closed.length, 0);
    await nightSweep(h.db, h.config, h.outbox, h.now);
    assert.equal(mails('night-player').length, 2);
  });

  it('a night with no time zone ends at 5 a.m. UTC; the pool day boundaries', async () => {
    assert.equal(poolDayEndMs('2026-12-06', 'UTC'), Date.UTC(2026, 11, 7, 5, 0));
    assert.equal(poolDayEndMs('2026-12-06', 'America/Toronto'), Date.UTC(2026, 11, 7, 10, 0));
    assert.equal(poolDayEndMs('2026-12-06', 'Asia/Kolkata'), Date.UTC(2026, 11, 6, 23, 30));
    assert.equal(poolDayStartMs(Date.UTC(2026, 11, 7, 3, 0), 'UTC'), Date.UTC(2026, 11, 6, 5, 0));
    assert.equal(poolDayStartMs(Date.UTC(2026, 11, 7, 9, 0), 'America/Toronto'), Date.UTC(2026, 11, 6, 10, 0));
    const w = await nightWorld();
    const g = await recordOk(w.manager.client, w.spaceId, { winners: [w.pat], losers: [w.ana] });
    h.now = Date.UTC(2026, 11, 7, 5, 30);
    await closeNights(h.db, h.now);
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}/sessions/${g.sessionId}`)).json.session.endedAt, Date.UTC(2026, 11, 7, 5, 0));
  });

  it('“Your night at” turned off on /account: not sent (kept as told)', async () => {
    const w = await nightWorld();
    assert.deepEqual((await w.player.client.get('/players/me/emails')).json, { nightEmail: true, changesEmail: true });
    const off = await w.player.client.post('/players/me/emails', { nightEmail: false });
    expectStatus(off, 200);
    assert.deepEqual(off.json, { nightEmail: false, changesEmail: true });
    assert.equal((await w.player.client.post('/players/me/emails', { nightEmail: 'no' })).status, 400);
    assert.equal((await w.player.client.post('/players/me/emails', { other: true })).status, 400);
    const g = await recordOk(w.manager.client, w.spaceId, { winners: [w.pat], losers: [w.noraP] });
    expectStatus(await close(w.owner.client, w.spaceId, g.sessionId), 200);
    await h.settle();
    assert.deepEqual(mails('night-player').map((m) => m.to), [w.nora.user.email.toLowerCase()]);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM night_results WHERE skipped = 'off' AND player_id = ?1", w.pat), 1);
  });
});

describe('📧 Email the night’s results (D1.2)', () => {
  it('🔔 only the players of this night - the owner’s, managers’ and super managers’ choice (2026-12-21)', async () => {
    const w = await nightWorld();
    const g = await recordOk(w.manager.client, w.spaceId, { winners: [w.pat], losers: [w.ana] });
    await recordOk(w.manager.client, w.spaceId, { winners: [w.noraP], losers: [w.bo] });
    const sid = g.sessionId;
    // Manny didn't play (🔔 on every night); Pat played but turned his own 🔔 off; Nora played
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${w.manny}/update`, { reportEmail: true }), 200);
    expectStatus(await w.player.client.post(`/players/me/clubs/${w.spaceId}/report`, { on: false }), 200);
    const roster = (await w.owner.client.get(`/spaces/${w.spaceId}/players`)).json.players;
    const nameOf = (id: string) => roster.find((p: any) => p.playerId === id).name;
    const night = (by: Client, q = '') => by.get(`/spaces/${w.spaceId}/sessions/${sid}/night${q}`);
    assert.deepEqual((await night(w.owner.client)).json.recipientNames, [nameOf(w.noraP), nameOf(w.manny)].sort((x, y) => x.localeCompare(y)), 'everyone with 🔔 on');
    assert.deepEqual((await night(w.owner.client, '?scope=played')).json.recipientNames, [nameOf(w.noraP)], 'only who played - not one who turned it off');
    assert.deepEqual((await night(w.manager.client, '?scope=all')).json.recipientNames.length, 2);
    assert.equal((await night(w.owner.client, '?scope=some')).status, 400);
    assert.equal((await night(w.starter.client, '?scope=played')).status, 403, 'a game starter: everyone, not a choice');
    assert.equal((await w.starter.client.post(`/spaces/${w.spaceId}/sessions/${sid}/email`, { scope: 'played' })).status, 403);
    const texts = await w.manager.client.get(`/spaces/${w.spaceId}/sessions/${sid}/night/texts?scope=played`);
    expectStatus(texts, 200);
    assert.deepEqual(texts.json.recipients.map((r: any) => r.playerId), [w.noraP]);
    const r = await w.owner.client.post(`/spaces/${w.spaceId}/sessions/${sid}/email`, { scope: 'played' });
    expectStatus(r, 200, 'email');
    assert.deepEqual(r.json, { sent: 1, copy: false });
    await h.settle();
    assert.deepEqual(mails('night-results').map((m) => m.to), [w.nora.user.email.toLowerCase()]);
  });

  it("to the Club's players who get them - linked accounts that played, or turned 🔔 report on - with a copy to me; counts and the Club's number only", async () => {
    const w = await nightWorld();
    const g = await recordOk(w.manager.client, w.spaceId, { winners: [w.pat], losers: [w.ana] });
    await recordOk(w.manager.client, w.spaceId, { winners: [w.noraP], losers: [w.bo] });
    const sid = g.sessionId;
    // Manny's player didn't play, but the owner turned his 🔔 report on: every night
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${w.manny}/update`, { reportEmail: true }), 200);
    const before = (await w.owner.client.get(`/spaces/${w.spaceId}/sessions/${sid}/night`)).json;
    assert.equal(before.recipients, 3);
    // (who, before sending: their roster names - never an address - 2026-12-21)
    const roster = (await w.owner.client.get(`/spaces/${w.spaceId}/players`)).json.players;
    const nameOf = (id: string) => roster.find((p: any) => p.playerId === id).name;
    assert.deepEqual(before.recipientNames, [nameOf(w.pat), nameOf(w.noraP), nameOf(w.manny)].sort((x, y) => x.localeCompare(y)));
    assert.ok(!JSON.stringify(before).includes('@'), 'no address in the answer');
    assert.equal((await w.starter.client.get(`/spaces/${w.spaceId}/sessions/${sid}/night`)).json.recipientNames.length, 3, 'a game starter (who may send it) sees them too');
    // 📱 to text it from my own phone (2026-12-21): who, with the phone on their account (Nora has none now) - for the
    // owner and managers only; each read in the Club's Activity, never the number
    await h.db.prepare('UPDATE users SET phone = NULL WHERE id = ?1').bind(w.nora.user.id).run();
    const texts = await w.owner.client.get(`/spaces/${w.spaceId}/sessions/${sid}/night/texts`);
    expectStatus(texts, 200, 'texts');
    assert.deepEqual(texts.json, {
      recipients: [w.pat, w.manny].map((id) => ({ playerId: id, name: nameOf(id), phone: '+15550100000' })).sort((x, y) => x.name.localeCompare(y.name)),
      noPhone: [nameOf(w.noraP)],
    });
    expectStatus(await w.manager.client.get(`/spaces/${w.spaceId}/sessions/${sid}/night/texts`), 200, 'a manager too');
    assert.equal((await w.starter.client.get(`/spaces/${w.spaceId}/sessions/${sid}/night/texts`)).status, 403, 'a game starter may email it, not see phones');
    assert.equal((await w.player.client.get(`/spaces/${w.spaceId}/sessions/${sid}/night/texts`)).status, 403);
    assert.equal((await w.outsider.client.get(`/spaces/${w.spaceId}/sessions/${sid}/night/texts`)).status, 404);
    const reads = await events(w.owner.client, w.spaceId, 'night_phones_read');
    assert.equal(reads.length, 2, 'each read kept');
    assert.ok(!JSON.stringify(reads).includes('555'), 'never the number');
    const contactsKind = await w.owner.client.get(`/spaces/${w.spaceId}/events?kind=contacts&limit=100`);
    assert.equal(contactsKind.json.events.filter((e: any) => e.type === 'night_phones_read').length, 2, 'under the contacts filter');
    await h.db.prepare('UPDATE users SET phone = ?2 WHERE id = ?1').bind(w.nora.user.id, '+15550100000').run(); // (as stored: helpers.ts TEST_PHONE normalised)
    // a player may not send it; someone outside the Club doesn't see it
    assert.equal((await w.player.client.post(`/spaces/${w.spaceId}/sessions/${sid}/email`, {})).status, 403);
    assert.equal((await w.outsider.client.post(`/spaces/${w.spaceId}/sessions/${sid}/email`, {})).status, 404);
    assert.equal((await w.starter.client.post(`/spaces/${w.spaceId}/sessions/${sid}/email`, { copyToMe: true, everyone: true })).status, 400);
    const r = await w.starter.client.post(`/spaces/${w.spaceId}/sessions/${sid}/email`, { copyToMe: true });
    expectStatus(r, 200, 'email');
    assert.deepEqual(r.json, { sent: 3, copy: true });
    await h.settle();
    const sent = mails('night-results');
    assert.deepEqual(sent.map((m) => m.to).sort(), [w.player.user.email, w.manager.user.email, w.nora.user.email, w.starter.user.email].map((e) => e.toLowerCase()).sort());
    for (const m of sent) {
      noNames(m.text);
      noNames(m.html);
      assert.match(m.text, /The night of 2026-12-06 at Club № C-000001 is in: 2 games, 4 players\./);
    }
    const toPat = mails('night-results', w.player.user.email)[0]!;
    assert.match(toPat.text, /Your night: 1 game, 1 won - 0 lost/);
    assert.equal(toPat.link, `${h.config.appOrigin}/manage?club=${encodeURIComponent(w.spaceId)}&show=tonight&session=${sid}`);
    assert.equal(mails('night-results', w.nora.user.email)[0]!.link, `${h.config.appOrigin}/account#last-night`, 'not a member: her own night');
    assert.ok(!/Your night:/.test(mails('night-results', w.manager.user.email)[0]!.text), "Manny didn't play");
    assert.equal((await events(w.owner.client, w.spaceId, 'night_emailed'))[0].info.day, '2026-12-06');
    // once in 10 minutes a night
    const again = await w.manager.client.post(`/spaces/${w.spaceId}/sessions/${sid}/email`, {});
    assert.equal(again.status, 429);
    assert.equal(again.json.error, 'rate_limited');
    assert.ok(again.json.retryAfter > 0 && again.json.retryAfter <= 600);
    // Pat turns it off himself: not sent to him any more
    expectStatus(await w.player.client.post(`/players/me/clubs/${w.spaceId}/report`, { on: false }), 200);
    h.advance(10 * MIN);
    const third = await w.manager.client.post(`/spaces/${w.spaceId}/sessions/${sid}/email`, {});
    expectStatus(third, 200);
    assert.equal(third.json.sent, 2);
    assert.deepEqual((await w.owner.client.get(`/spaces/${w.spaceId}/sessions/${sid}/night`)).json.emailed, { count: 2, lastAt: h.now });
  });

  it('a night with nothing that counts: 409', async () => {
    const w = await nightWorld();
    const g = await recordOk(w.manager.client, w.spaceId, { winners: [w.pat], losers: [w.ana] });
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/void`, { reason: 'test' }), 200);
    assert.equal((await w.owner.client.post(`/spaces/${w.spaceId}/sessions/${g.sessionId}/email`, {})).status, 409);
  });
});

describe('✏️ Change winner… (D1.4)', () => {
  it('the game taken back with the reason and a corrected copy recorded in its place - sides as picked, ratings worked out again; changed back too', async () => {
    const w = await nightWorld();
    const g = await recordOk(w.owner.client, w.spaceId, { winners: [w.ana], losers: [w.bo], details: { scores: { [w.ana]: 1, [w.bo]: 0 } } });
    await recordOk(w.owner.client, w.spaceId, { winners: [w.bo], losers: [w.pat] });
    const same = await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/change-winner`, { reason: 'wrong button', winners: [w.ana], losers: [w.bo] });
    assert.equal(same.status, 400);
    const missing = await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/change-winner`, { reason: 'wrong button', winners: [w.bo], losers: [w.pat] });
    assert.equal(missing.status, 400);
    assert.equal((await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/change-winner`, { winners: [w.bo], losers: [w.ana] })).json.field, 'reason');
    assert.equal((await w.player.client.post(`/spaces/${w.spaceId}/games/${g.id}/change-winner`, { reason: 'x', winners: [w.bo], losers: [w.ana] })).status, 403);
    const r = await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/change-winner`, { reason: 'wrong button', winners: [w.bo], losers: [w.ana] });
    expectStatus(r, 200, 'change winner');
    const copy = r.json.game;
    assert.equal(r.json.replaced, g.id);
    assert.deepEqual([copy.winners.map((p: any) => p.name), copy.losers.map((p: any) => p.name), copy.correctedFrom, copy.counted, copy.playedAt, copy.sessionId], [['Bo'], ['Ana'], g.id, true, g.playedAt, g.sessionId]);
    assert.deepEqual(copy.details, { scores: { [w.ana]: 1, [w.bo]: 0 } }, 'its details as they were');
    assert.equal(copy.recordedBy.userId, w.owner.user.id);
    const old = (await w.owner.client.get(`/spaces/${w.spaceId}/games/${g.id}`)).json.game;
    assert.deepEqual([old.voided, old.voidReason, old.voidRole], [true, 'wrong button', 'owner']);
    await assertRatingsReplay(h, 'changed');
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM record_changes WHERE game_id = ?1 AND kind = 'edited' AND ref_id = ?2", g.id, copy.id), 2);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM record_changes WHERE game_id = ?1 AND kind = 'voided'", g.id), 0);
    const ev = (await events(w.owner.client, w.spaceId, 'game_winner_changed'))[0];
    assert.deepEqual([ev.detail, ev.info.replaced, ev.info.reason, ev.info.players.find((p: any) => p.won).name, ev.info.before.find((p: any) => p.won).name], [`game:${copy.id}`, g.id, 'wrong button', 'Bo', 'Ana']);
    // changed back: the first result at that time is stored (taken back) - a millisecond later
    const back = await w.owner.client.post(`/spaces/${w.spaceId}/games/${copy.id}/change-winner`, { reason: 'it was right', winners: [w.ana], losers: [w.bo] });
    expectStatus(back, 200, 'change back');
    assert.equal(back.json.game.playedAt, g.playedAt + 1);
    assert.equal(back.json.game.correctedFrom, copy.id);
    await assertRatingsReplay(h, 'changed back');
    assert.equal((await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/change-winner`, { reason: 'x', winners: [w.bo], losers: [w.ana] })).status, 409, 'taken back');
  });

  it("a game starter's game of another day: asked of a manager, who allows it - the change made then", async () => {
    const w = await nightWorld();
    const g = await recordOk(w.starter.client, w.spaceId, { winners: [w.ana], losers: [w.bo] });
    h.advance(13 * HOUR);
    const asked = await w.starter.client.post(`/spaces/${w.spaceId}/games/${g.id}/change-winner`, { reason: 'Bo won', winners: [w.bo], losers: [w.ana] });
    expectStatus(asked, 202, 'asked');
    assert.deepEqual(asked.json, { requested: true, needs: 'manager' });
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}/games/${g.id}`)).json.game.voided, false, 'it counts until a manager answers');
    const req = (await w.manager.client.get(`/spaces/${w.spaceId}/void-requests`)).json.requests[0];
    assert.deepEqual([req.gameId, req.correction.winners.map((p: any) => p.name), req.correction.losers.map((p: any) => p.name)], [g.id, ['Bo'], ['Ana']]);
    const ok = await w.manager.client.post(`/spaces/${w.spaceId}/void-requests/${req.id}/approve`, {});
    expectStatus(ok, 200, 'approve');
    assert.deepEqual([ok.json.game.winners[0].name, ok.json.game.correctedFrom, ok.json.replaced], ['Bo', g.id, g.id]);
    const old = (await w.owner.client.get(`/spaces/${w.spaceId}/games/${g.id}`)).json.game;
    assert.deepEqual([old.voided, old.voidReason, old.voidRole], [true, 'Bo won', 'manager']);
    assert.deepEqual((await w.manager.client.get(`/spaces/${w.spaceId}/void-requests`)).json.requests, []);
    await assertRatingsReplay(h, 'asked and allowed');
  });
});

describe('“Changes to my record” (D4)', () => {
  it('every kind - back-dated, a big rating move, on and off a roster, renamed, merged, a winner changed - each naming its Club and who; seen; 🚩 This is wrong', async () => {
    const w = await nightWorld();
    // a game dated last night, sent now: a line for each of its players (none for a game of today)
    await recordOk(w.manager.client, w.spaceId, { ts: iso(Date.UTC(2026, 11, 6, 3, 0)), winners: [w.pat], losers: [w.ana] });
    await recordOk(w.manager.client, w.spaceId, { winners: [w.pat], losers: [w.ana] });
    // races to 9 (a rack's weight 3): Bo beats Pat until he's far ahead, then Pat beats him - a move over 50 points
    for (let i = 0; i < 4; i++) await recordOk(w.manager.client, w.spaceId, { winners: [w.bo], losers: [w.pat], target: 9 });
    const upset = await recordOk(w.manager.client, w.spaceId, { winners: [w.pat], losers: [w.bo], target: 9 });
    const big = upset.winners[0].delta;
    assert.ok(big > 50, `an upset of ${big}`);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${w.pat}/update`, { active: false }), 200);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${w.pat}/update`, { active: true }), 200);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${w.pat}/update`, { name: 'Patrick' }), 200);
    // a merge into Pat (a linked player: a super manager's to do)
    const dup = await addPlayer(w.owner.client, w.spaceId, 'Pat 2');
    expectStatus(await w.admin.client.post('/players/merge', { fromPlayerId: dup, intoPlayerId: w.pat }), 200, 'merge');
    const g = await recordOk(w.owner.client, w.spaceId, { winners: [w.ana], losers: [w.pat] });
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/change-winner`, { reason: 'Pat won', winners: [w.pat], losers: [w.ana] }), 200);
    const r = await w.player.client.get('/players/me/changes');
    expectStatus(r, 200);
    const kinds = r.json.changes.map((x: any) => x.kind);
    assert.deepEqual(kinds, ['edited', 'merged', 'renamed', 'roster_added', 'roster_removed', 'rating_jump', 'backdated']);
    const by = (k: string) => r.json.changes.find((x: any) => x.kind === k);
    assert.deepEqual([by('backdated').actor.name, by('backdated').role, by('backdated').detail, by('backdated').game.winners[0].name], ['Manny Manager', 'manager', { games: 1 }, 'Pat']);
    assert.deepEqual([by('rating_jump').detail, by('rating_jump').actor, by('rating_jump').game.id], [{ delta: big }, null, upset.id]);
    assert.deepEqual([by('roster_removed').actor.name, by('roster_removed').role, by('roster_removed').club.serial], ['Olive Owner', 'owner', 'C-000001']);
    assert.deepEqual(by('renamed').detail, { oldName: 'Pat', newName: 'Patrick' });
    assert.deepEqual([by('merged').detail, by('merged').role], [{ fromName: 'Pat 2', intoName: 'Patrick' }, 'super']);
    assert.deepEqual([by('edited').reason, by('edited').game.winners[0].name, by('edited').detail.corrected.winners[0].name], ['Pat won', 'Ana', 'Patrick']);
    assert.equal(r.json.unseen, 7);
    assert.ok(r.json.changes.every((x: any) => x.new === true && x.disputed === false));
    assert.equal((await w.player.client.get('/players/me/notices')).json.unseenChanges, 7);
    // seen: the dot goes until something new comes
    const seen = await w.player.client.post('/players/me/changes/seen', {});
    expectStatus(seen, 200);
    assert.equal(seen.json.seenAt, h.now);
    const after = (await w.player.client.get('/players/me/changes')).json;
    assert.deepEqual([after.unseen, after.seenAt, after.changes.some((x: any) => x.new)], [0, h.now, false]);
    h.advance(MIN);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${w.pat}/update`, { name: 'Pat' }), 200);
    assert.equal((await w.player.client.get('/players/me/notices')).json.unseenChanges, 1);
    // 🚩 This is wrong: kept once, a line in the Club's Activity, the super admin's flag with who said it
    const line = by('roster_removed');
    const d1 = await w.player.client.post(`/players/me/changes/${line.id}/dispute`, {});
    expectStatus(d1, 200);
    assert.deepEqual(d1.json, { ok: true, disputed: true });
    expectStatus(await w.player.client.post(`/players/me/changes/${line.id}/dispute`, {}), 200, 'again: the same');
    assert.equal((await w.player.client.get('/players/me/changes')).json.changes.find((x: any) => x.id === line.id).disputed, true);
    const disputed = await events(w.owner.client, w.spaceId, 'record_disputed');
    assert.equal(disputed.length, 1);
    assert.deepEqual([disputed[0].detail, disputed[0].info.changeKind, disputed[0].info.playerName], [`change:${line.id}`, 'roster_removed', 'Pat']);
    const row = (await w.admin.client.get('/admin/spaces?deleted=none&limit=100')).json.spaces.find((s: any) => s.id === w.spaceId);
    assert.ok(row.flags.includes('player_disputes'), JSON.stringify(row.flags));
    assert.deepEqual([row.flagDetails.player_disputes.count, row.flagDetails.player_disputes.people.map((p: any) => p.name), row.flagDetails.player_disputes.group], [1, ['Pat Player'], 'voids']);
    // not mine: 404 (Ana's line - nobody's account); nonsense: 404
    const anaLine = (await h.db.prepare("SELECT id FROM record_changes WHERE player_id = ?1 LIMIT 1").bind(w.ana).first<{ id: number }>())!.id;
    assert.equal((await w.player.client.post(`/players/me/changes/${anaLine}/dispute`, {})).status, 404);
    assert.equal((await w.player.client.post('/players/me/changes/abc/dispute', {})).status, 404);
    assert.equal((await w.outsider.client.post(`/players/me/changes/${line.id}/dispute`, {})).status, 404);
  });

  it('a backup merged in: one line per player with its games, not one per game', async () => {
    const w = await nightWorld();
    const imp = await w.owner.client.post('/imports', { label: 'Old phone', timeZone: 'UTC' });
    expectStatus(imp, 201);
    const ts = (d: number) => iso(Date.UTC(2026, 11, d, 20, 0));
    expectStatus(
      await w.owner.client.post(`/imports/${imp.json.import.id}/batches`, {
        gameHistory: [1, 2, 3].map((d) => ({ ts: ts(d), gameType: '8ball', gameLabel: '8-Ball', target: 1, unit: 'rack', winnerNames: ['Pat'], opponentNames: ['Ana'] })),
      }),
      200,
    );
    const s = (await w.owner.client.get(`/imports/${imp.json.import.id}`)).json;
    const players = s.players.filter((p: any) => p.games > 0).map((p: any) => ({ key: p.key, playerId: p.name === 'Pat' ? w.pat : w.ana }));
    expectStatus(await w.owner.client.post(`/imports/${imp.json.import.id}/merge`, { spaceId: w.spaceId, players }), 200, 'merge');
    const lines = (await w.player.client.get('/players/me/changes')).json.changes.filter((x: any) => x.kind === 'backdated');
    assert.deepEqual(lines.map((x: any) => [x.detail.games, x.detail.importId, x.game, x.actor.name]), [[3, imp.json.import.id, null, 'Olive Owner']]);
  });

  it('the daily digest: counts and Club numbers, never a name - at most once in 20 hours, only something new, not my own changes, and off when turned off', async () => {
    const w = await nightWorld();
    const g = await recordOk(w.manager.client, w.spaceId, { winners: [w.pat], losers: [w.ana] });
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/void`, { reason: 'too many beers' }), 200);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${w.manny}/update`, { name: 'Mannix' }), 200);
    await nightSweep(h.db, h.config, h.outbox, h.now);
    const pat = mails('record-digest', w.player.user.email);
    assert.equal(pat.length, 1);
    assert.match(pat[0]!.text, /Since the last email: 1 game taken back - in Club № C-000001\./);
    assert.match(pat[0]!.link, /\/account#changes$/);
    noNames(pat[0]!.text);
    noNames(pat[0]!.html);
    assert.equal(mails('record-digest', w.manager.user.email).length, 1, 'Manny renamed');
    // the next sweep: nothing new
    h.advance(HOUR);
    await nightSweep(h.db, h.config, h.outbox, h.now);
    assert.equal(mails('record-digest').length, 2);
    // something new - but not before 20 hours
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/restore`, {}), 200);
    await nightSweep(h.db, h.config, h.outbox, h.now);
    assert.equal(mails('record-digest', w.player.user.email).length, 1);
    h.advance(20 * HOUR);
    await nightSweep(h.db, h.config, h.outbox, h.now);
    assert.match(mails('record-digest', w.player.user.email)[1]!.text, /1 game put back/);
    // turned off: the lines are taken as told, no email
    expectStatus(await w.manager.client.post('/players/me/emails', { changesEmail: false }), 200);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${w.manny}/update`, { name: 'Manny' }), 200);
    h.advance(21 * HOUR);
    await nightSweep(h.db, h.config, h.outbox, h.now);
    assert.equal(mails('record-digest', w.manager.user.email).length, 1);
    // my own changes: the owner takes back a game of her own player - no digest for that
    const own = await recordOk(w.owner.client, w.spaceId, { winners: [w.olive], losers: [w.ana] });
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${own.id}/void`, { reason: 'test' }), 200);
    h.advance(21 * HOUR);
    await nightSweep(h.db, h.config, h.outbox, h.now);
    assert.equal(mails('record-digest', w.owner.user.email).length, 0);
  });
});

describe('🔔 who gets the results (D2.1)', () => {
  it("a manager sets a linked player's 🔔 report on /manage › Edit… - never back on once she turned it off; she sets her own; nobody's for a player with no account", async () => {
    const w = await nightWorld();
    const entry = async (id: string) => (await w.owner.client.get(`/spaces/${w.spaceId}/players`)).json.players.find((p: any) => p.playerId === id);
    assert.deepEqual([(await entry(w.pat)).reportEmail, (await entry(w.pat)).reportEmailBy, (await entry(w.ana)).reportEmail], [true, null, null]);
    assert.equal((await w.player.client.get(`/spaces/${w.spaceId}/players`)).json.players.find((p: any) => p.playerId === w.pat).reportEmail, undefined, 'only for the Club’s admins');
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/players/${w.pat}/update`, { reportEmail: false }), 200);
    assert.deepEqual([(await entry(w.pat)).reportEmail, (await entry(w.pat)).reportEmailBy], [false, 'manager']);
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/players/${w.pat}/update`, { reportEmail: true }), 200, 'a manager turns back on what a manager turned off');
    // Pat turns it off himself (the Day Report's "🔔 Send me the day's report")
    const mine = await w.player.client.post(`/players/me/clubs/${w.spaceId}/report`, { on: false });
    expectStatus(mine, 200);
    assert.deepEqual(mine.json, { reportEmail: false });
    assert.equal((await w.player.client.get('/players/me')).json.player.clubs.find((c: any) => c.id === w.spaceId).reportEmail, false);
    const refused = await w.owner.client.post(`/spaces/${w.spaceId}/players/${w.pat}/update`, { reportEmail: true });
    assert.equal(refused.status, 409);
    assert.equal(refused.json.error, 'player_choice');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/players/${w.pat}/update`, { reportEmail: false }), 200, 'off stays allowed');
    expectStatus(await w.player.client.post(`/players/me/clubs/${w.spaceId}/report`, { on: true }), 200);
    assert.deepEqual([(await entry(w.pat)).reportEmail, (await entry(w.pat)).reportEmailBy], [true, 'player']);
    const unlinked = await w.owner.client.post(`/spaces/${w.spaceId}/players/${w.ana}/update`, { reportEmail: true });
    assert.equal(unlinked.status, 409);
    assert.equal(unlinked.json.error, 'not_linked');
    assert.equal((await w.player.client.post(`/spaces/${w.spaceId}/players/${w.pat}/update`, { reportEmail: true })).status, 403);
    assert.equal((await w.starter.client.post(`/spaces/${w.spaceId}/players/${w.pat}/update`, { reportEmail: true })).status, 403);
    // not a Club of mine / no player of mine / a bad body
    assert.equal((await w.outsider.client.post(`/players/me/clubs/${w.spaceId}/report`, { on: false })).status, 404);
    assert.equal((await w.player.client.post('/players/me/clubs/nope/report', { on: false })).status, 404);
    assert.equal((await w.player.client.post(`/players/me/clubs/${w.spaceId}/report`, {})).status, 400);
  });
});
