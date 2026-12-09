// 🚩 The flags on a Club, for super managers (2026-12-09, the signed-in night test: the flags cried wolf on honest
// nights and missed real cheating - the owner's A11, A10 part 3b and A12 part 4): 'isolated' only with 3 live Clubs,
// 'burst' per table-hour, the flags that point at a person (backup_merged, voids_of_others, identity_changes,
// starter_new_names) with their people, "✓ Looked at it" hiding a flag until new evidence arrives, the daily email of
// new flags, and "Approved by Sam" after ✅.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { noticeClubFlags } from '../src/club-flags.ts';
import { recordSpaceEvent } from '../src/space-store.ts';
import type { Harness } from './helpers.ts';
import { addPlayer, recordOk } from './club-helpers.ts';
import { createSpace, expectStatus, joinVia, person, siteManagerPerson, spaceHarness, type Person } from './space-helpers.ts';

let h: Harness;
afterEach(() => {
  h.close();
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** A Club's row on the super managers' list. */
const rowOf = async (boss: Person, id: string) => (await boss.client.get('/admin/spaces?deleted=none&limit=100')).json.spaces.find((s: any) => s.id === id);
/** Games at the start of an hour already gone (after the Club was made), one a minute from `minute`. */
const hourAgo = () => Math.floor((h.now - HOUR) / HOUR) * HOUR;
const flagMails = () => h.outbox.messages.filter((m) => m.kind === 'club-flags');
/** Days later, the super manager's session kept alive on the way (it slides: 30 days from the last request). */
async function daysLater(boss: Person, days: number): Promise<void> {
  for (let left = days; left > 0; left -= 10) {
    h.advance(Math.min(10, left) * DAY);
    expectStatus(await boss.client.get('/me'), 200);
  }
}

/** A Club with an owner and n players on its roster (no contact details). */
async function clubWith(owner: Person, name: string, n: number): Promise<{ id: string; inviteCode: string; players: string[] }> {
  const c = await createSpace(owner.client, name);
  const players: string[] = [];
  for (let i = 0; i < n; i++) players.push(await addPlayer(owner.client, c.id, `${name} ${i + 1}`));
  return { id: c.id, inviteCode: c.inviteCode, players };
}

describe("🚩 the Club's own flags, made honest", () => {
  beforeEach(() => {
    h = spaceHarness();
  });

  it("'isolated' waits for 3 live Clubs: with one or two, nobody can play anywhere else", async () => {
    const boss = await siteManagerPerson(h, 'boss@example.com', 'The Boss');
    const olive = await person(h, undefined, 'Olive Owner');
    const lonely = await clubWith(olive, 'Lonely', 4);
    await createSpace(boss.client, 'Second Club');
    assert.ok(!(await rowOf(boss, lonely.id)).flags.includes('isolated'), 'two live Clubs: not isolated');
    const third = await createSpace(boss.client, 'Third Club');
    const row = await rowOf(boss, lonely.id);
    assert.ok(row.flags.includes('isolated'), 'three live Clubs: isolated');
    assert.equal(row.flagDetails.isolated.count, 4);
    assert.equal(row.flagDetails.isolated.group, 'roster');
    // (a deleted Club isn't live)
    expectStatus(await boss.client.post(`/admin/spaces/${third.id}/delete`, { reason: 'Test' }), 200);
    assert.ok(!(await rowOf(boss, lonely.id)).flags.includes('isolated'), 'back to two live Clubs');
  });

  it("'burst' is games per table-hour: two tables at 25 an hour aren't flagged, 26 on one table neither; 41 on one table is", async () => {
    const boss = await siteManagerPerson(h, 'boss@example.com', 'The Boss');
    const olive = await person(h, undefined, 'Olive Owner');
    const manny = await person(h, undefined, 'Manny Manager');
    const busy = await clubWith(olive, 'Busy Bar', 4);
    await joinVia(olive.client, manny.client, busy.id, busy.inviteCode, 'manager');
    h.advance(2 * HOUR);
    const [a, b, c, d] = busy.players as [string, string, string, string];
    // (Winner Stays on two tables: Olive's board and Manny's, 25 racks each in one hour)
    for (let i = 0; i < 25; i++) {
      await recordOk(olive.client, busy.id, { winners: [a], losers: [b], ts: new Date(hourAgo() + i * 120_000).toISOString() });
      await recordOk(manny.client, busy.id, { winners: [c], losers: [d], ts: new Date(hourAgo() + i * 120_000 + 30_000).toISOString() });
    }
    assert.ok(!(await rowOf(boss, busy.id)).flags.includes('burst'), '50 games in one hour on 2 tables: 25 a table');

    const xavier = await person(h, undefined, 'Xavier Cheat');
    const fake = await clubWith(xavier, 'Fake', 2);
    h.advance(2 * HOUR);
    for (let i = 0; i < 26; i++) await recordOk(xavier.client, fake.id, { winners: [fake.players[0]!], losers: [fake.players[1]!], ts: new Date(hourAgo() + i * 60_000).toISOString() });
    assert.ok(!(await rowOf(boss, fake.id)).flags.includes('burst'), '26 in an hour on one table (the old rule flagged it)');
    for (let i = 26; i < 41; i++) await recordOk(xavier.client, fake.id, { winners: [fake.players[0]!], losers: [fake.players[1]!], ts: new Date(hourAgo() + i * 60_000).toISOString() });
    const row = await rowOf(boss, fake.id);
    assert.ok(row.flags.includes('burst'), '41 in one hour on one table');
    const burst = row.flagDetails.burst;
    assert.deepEqual([burst.count, burst.tables, burst.perTable, burst.hourAt, burst.group], [41, 1, 41, hourAgo(), 'recorded']);
    assert.deepEqual(burst.people, [{ userId: xavier.user.id, name: 'Xavier Cheat', count: 41 }]);
  });
});

describe('🚩 flags that point at a person', () => {
  beforeEach(() => {
    h = spaceHarness();
  });

  it("'backup_merged': a backup's games merged into the Club, by whoever uploaded it - 30 days", async () => {
    const boss = await siteManagerPerson(h, 'boss@example.com', 'The Boss');
    const raf = await person(h, 'raf@example.com'); // (no name: the part of the address before the @)
    const club = await createSpace(raf.client, 'Raf Practice Room');
    const imp = await raf.client.post('/imports', { label: 'old phone', timeZone: 'UTC' });
    expectStatus(imp, 201);
    const at = (d: number) => new Date(Date.UTC(2026, 10, d, 20)).toISOString();
    const g = (ts: string, w: string, l: string) => ({ ts, gameType: '8ball', target: 1, unit: 'rack', winnerNames: [w], opponentNames: [l] });
    expectStatus(await raf.client.post(`/imports/${imp.json.import.id}/batches`, { gameHistory: [g(at(1), 'Ana', 'Bo'), g(at(2), 'Ana', 'Bo'), g(at(3), 'Bo', 'Ana')] }), 200);
    assert.ok(!(await rowOf(boss, club.id)).flags.includes('backup_merged'), 'staged, not merged yet');
    const merged = await raf.client.post(`/imports/${imp.json.import.id}/merge`, { spaceId: club.id, players: [{ key: 'ana', new: true }, { key: 'bo', new: true }] });
    expectStatus(merged, 200);
    const row = await rowOf(boss, club.id);
    assert.ok(row.flags.includes('backup_merged'));
    assert.deepEqual([row.flagDetails.backup_merged.count, row.flagDetails.backup_merged.imports, row.flagDetails.backup_merged.group], [3, 1, 'imports']);
    assert.deepEqual(row.flagDetails.backup_merged.people, [{ userId: raf.user.id, name: 'raf', count: 3 }]);
    await daysLater(boss, 31);
    assert.ok(!(await rowOf(boss, club.id)).flags.includes('backup_merged'), 'gone after 30 days');
  });

  it("'voids_of_others': 3 games someone else recorded, taken back by one person in 30 days - not a super manager's", async () => {
    const boss = await siteManagerPerson(h, 'boss@example.com', 'The Boss');
    const olive = await person(h, undefined, 'Olive Owner');
    const manny = await person(h, undefined, 'Manny Manager');
    const club = await clubWith(olive, 'Le Bar du Coin', 2);
    await joinVia(olive.client, manny.client, club.id, club.inviteCode, 'manager');
    // (since 2026-12-09, A3, a manager's take-back of a game he didn't record waits for the owner: the owner takes back
    // the manager's games here)
    const games = [];
    for (let i = 0; i < 5; i++) games.push(await recordOk(manny.client, club.id, { winners: [club.players[0]!], losers: [club.players[1]!] }));
    const own = await recordOk(olive.client, club.id, { winners: [club.players[1]!], losers: [club.players[0]!] });
    expectStatus(await olive.client.post(`/spaces/${club.id}/games/${own.id}/void`, { reason: 'x' }), 200);
    for (const g of games.slice(0, 2)) expectStatus(await olive.client.post(`/spaces/${club.id}/games/${g.id}/void`, { reason: 'x' }), 200);
    assert.ok(!(await rowOf(boss, club.id)).flags.includes('voids_of_others'), "two of Manny's and her own: not yet");
    expectStatus(await boss.client.post(`/spaces/${club.id}/games/${games[3].id}/void`, { reason: 'x' }), 200);
    assert.ok(!(await rowOf(boss, club.id)).flags.includes('voids_of_others'), "a super manager's take-back doesn't count");
    expectStatus(await olive.client.post(`/spaces/${club.id}/games/${games[2].id}/void`, { reason: 'x' }), 200);
    const row = await rowOf(boss, club.id);
    assert.ok(row.flags.includes('voids_of_others'));
    assert.deepEqual([row.flagDetails.voids_of_others.count, row.flagDetails.voids_of_others.group], [3, 'voids']);
    assert.deepEqual(row.flagDetails.voids_of_others.people, [{ userId: olive.user.id, name: 'Olive Owner', count: 3 }]);
    await daysLater(boss, 31);
    assert.ok(!(await rowOf(boss, club.id)).flags.includes('voids_of_others'), 'gone after 30 days');
  });

  it("'identity_changes': players merged and contact details changed in the Club, by who did it", async () => {
    const boss = await siteManagerPerson(h, 'boss@example.com', 'The Boss');
    const olive = await person(h, undefined, 'Olive Owner');
    const manny = await person(h, undefined, 'Manny Manager');
    const club = await clubWith(olive, 'Contacts Club', 2);
    await joinVia(olive.client, manny.client, club.id, club.inviteCode, 'manager');
    assert.ok(!(await rowOf(boss, club.id)).flags.includes('identity_changes'));
    expectStatus(await olive.client.post(`/spaces/${club.id}/players/${club.players[0]}/update`, { email: 'someone@example.com' }), 200);
    expectStatus(await olive.client.post(`/spaces/${club.id}/players/${club.players[0]}/update`, { name: 'Renamed' }), 200);
    // (a merge's event in the Club - written per Club by the merges' own fix, 2026-12-09)
    await recordSpaceEvent(h.db, { type: 'players_merged', spaceId: club.id, actorUserId: manny.user.id, targetPlayerId: club.players[1]!, detail: `from:${club.players[0]}` }, h.now);
    await recordSpaceEvent(h.db, { type: 'players_merged', spaceId: club.id, actorUserId: boss.user.id, viaSiteManager: true, detail: 'from:x' }, h.now);
    const row = await rowOf(boss, club.id);
    assert.ok(row.flags.includes('identity_changes'));
    const d = row.flagDetails.identity_changes;
    assert.deepEqual([d.count, d.merges, d.contacts], [2, 1, 1], "a rename isn't one, nor a super manager's merge");
    assert.deepEqual(
      d.people.map((p: any) => [p.name, p.count, p.group]).sort(),
      [['Manny Manager', 1, 'merges'], ['Olive Owner', 1, 'contacts']],
    );
  });

  it("'starter_new_names': a 🎱 game starter who puts more than 5 new names on the roster in one night", async () => {
    const boss = await siteManagerPerson(h, 'boss@example.com', 'The Boss');
    const olive = await person(h, undefined, 'Olive Owner');
    const kim = await person(h, undefined, 'Kim Starter');
    const club = await clubWith(olive, 'Starter Club', 0);
    await joinVia(olive.client, kim.client, club.id, club.inviteCode);
    expectStatus(await olive.client.post(`/spaces/${club.id}/members/${kim.user.id}/role`, { role: 'starter' }), 200);
    // (an owner adding names is no flag; five names one night and three the next aren't either)
    for (let i = 0; i < 8; i++) await addPlayer(olive.client, club.id, `Owner's ${i}`);
    for (let i = 0; i < 5; i++) await addPlayer(kim.client, club.id, `Night one ${i}`);
    h.advance(13 * HOUR);
    for (let i = 0; i < 3; i++) await addPlayer(kim.client, club.id, `Night two ${i}`);
    assert.ok(!(await rowOf(boss, club.id)).flags.includes('starter_new_names'));
    for (let i = 3; i < 6; i++) await addPlayer(kim.client, club.id, `Night two ${i}`);
    const row = await rowOf(boss, club.id);
    assert.ok(row.flags.includes('starter_new_names'), 'six names in one night');
    assert.deepEqual([row.flagDetails.starter_new_names.count, row.flagDetails.starter_new_names.group, row.flagDetails.starter_new_names.at], [6, 'roster', h.now]);
    assert.deepEqual(row.flagDetails.starter_new_names.people, [{ userId: kim.user.id, name: 'Kim Starter', count: 6 }]);
  });
});

describe('🚩 ✓ Looked at it, and the daily email', () => {
  beforeEach(() => {
    h = spaceHarness();
  });

  /** A Club where Olive, its owner, took back Manny's games (voids_of_others); the void count goes up with voidMore(). */
  async function voidsClub(boss: Person) {
    const olive = await person(h, undefined, 'Olive Owner');
    const manny = await person(h, undefined, 'Manny Manager');
    const club = await clubWith(olive, 'Totally <b>Real</b> Club', 2);
    await joinVia(olive.client, manny.client, club.id, club.inviteCode, 'manager');
    const voidMore = async (n: number) => {
      for (let i = 0; i < n; i++) {
        const g = await recordOk(manny.client, club.id, { winners: [club.players[0]!], losers: [club.players[1]!] });
        expectStatus(await olive.client.post(`/spaces/${club.id}/games/${g.id}/void`, { reason: 'x' }), 200);
      }
    };
    await voidMore(3);
    assert.ok((await rowOf(boss, club.id)).flags.includes('voids_of_others'));
    return { club, olive, manny, voidMore };
  }

  it('hides the flag until new evidence arrives (super managers only; the server\'s evidence, never the body\'s)', async () => {
    const boss = await siteManagerPerson(h, 'boss@example.com', 'The Boss');
    const { club, olive, voidMore } = await voidsClub(boss);
    const path = `/admin/spaces/${club.id}/flags/voids_of_others/review`;
    expectStatus(await olive.client.post(path, {}), 403, 'the owner');
    expectStatus(await boss.client.post(path, { evidence: 999 }), 400, 'nothing but {}');
    expectStatus(await boss.client.post(`/admin/spaces/${club.id}/flags/Bad-Code/review`, {}), 404);
    expectStatus(await boss.client.post(`/admin/spaces/${club.id}/flags/burst/review`, {}), 409, 'not up on this Club');
    expectStatus(await boss.client.post(`/admin/spaces/${club.id}/flags/voids_of_others/reopen`, {}), 409, 'nobody looked yet');
    const looked = await boss.client.post(path, {});
    expectStatus(looked, 200);
    assert.ok(!looked.json.flags.includes('voids_of_others') && looked.json.reviewedFlags.includes('voids_of_others'));
    let row = await rowOf(boss, club.id);
    assert.ok(!row.flags.includes('voids_of_others'), 'hidden');
    assert.deepEqual(row.reviewedFlags, ['voids_of_others'], '...but there to show ("Show reviewed")');
    assert.deepEqual([row.flagDetails.voids_of_others.reviewedBy, row.flagDetails.voids_of_others.reviewedAt], [{ userId: boss.user.id, name: 'The Boss' }, h.now]);
    h.advance(DAY);
    assert.ok(!(await rowOf(boss, club.id)).flags.includes('voids_of_others'), 'nothing new: still hidden the next day');
    await voidMore(1);
    row = await rowOf(boss, club.id);
    assert.ok(row.flags.includes('voids_of_others') && !row.reviewedFlags.includes('voids_of_others'), 'a 4th take-back: back');
    assert.equal(row.flagDetails.voids_of_others.count, 4);
    // looked at again, then the look taken back ("Show it again")
    expectStatus(await boss.client.post(path, {}), 200);
    const back = await boss.client.post(`/admin/spaces/${club.id}/flags/voids_of_others/reopen`, {});
    expectStatus(back, 200);
    assert.ok(back.json.flags.includes('voids_of_others') && back.json.flagDetails.voids_of_others.reviewedAt === undefined);
  });

  it('the daily email lists only the flags new since the last one - by Club number, never a name - at most once a day', async () => {
    const boss = await siteManagerPerson(h, 'boss@example.com', 'The Boss');
    expectStatus(await boss.client.get('/admin/spaces'), 200); // (the ADMIN_EMAILS account written into super_managers)
    const { club, voidMore } = await voidsClub(boss);
    const serial = (await rowOf(boss, club.id)).serial;
    assert.equal(await noticeClubFlags(h.db, h.config, h.outbox, h.now), 1);
    let mails = flagMails();
    assert.equal(mails.length, 1);
    assert.equal(mails[0]!.to, 'boss@example.com');
    assert.match(mails[0]!.text, new RegExp(`Club № ${serial}: games taken back by someone who didn't record them\\.`));
    assert.ok(!/Real|Manny|Olive|<b>/.test(mails[0]!.text + mails[0]!.html), 'no Club name, no person, nothing anyone typed');
    assert.equal(mails[0]!.link, `${h.config.appOrigin}/admin`);

    // nothing new: no email; something new the same day: it waits for tomorrow
    h.advance(HOUR);
    assert.equal(await noticeClubFlags(h.db, h.config, h.outbox, h.now), 0);
    const olive2 = await person(h, undefined, 'Other Owner');
    const second = await clubWith(olive2, 'Second', 2);
    const imp = await olive2.client.post('/imports', { timeZone: 'UTC' });
    await olive2.client.post(`/imports/${imp.json.import.id}/batches`, { gameHistory: [{ ts: new Date(Date.UTC(2026, 10, 2, 20)).toISOString(), gameType: '8ball', winnerNames: ['Cy'], opponentNames: ['Di'] }] });
    expectStatus(await olive2.client.post(`/imports/${imp.json.import.id}/merge`, { spaceId: second.id, players: [{ key: 'cy', new: true }, { key: 'di', new: true }] }), 200);
    assert.equal(await noticeClubFlags(h.db, h.config, h.outbox, h.now), 0, 'not twice in a day');
    assert.equal(flagMails().length, 1);

    // the next day: only the new one
    h.advance(DAY);
    assert.equal(await noticeClubFlags(h.db, h.config, h.outbox, h.now), 1);
    mails = flagMails();
    assert.equal(mails.length, 2);
    const secondSerial = (await rowOf(boss, second.id)).serial;
    assert.match(mails[1]!.text, new RegExp(`Club № ${secondSerial}: [^\\n]*a backup merged\\.`));
    assert.ok(!mails[1]!.text.includes(serial), 'the first Club was told already');

    // a flag looked at, then back with new evidence: new again
    expectStatus(await boss.client.post(`/admin/spaces/${club.id}/flags/voids_of_others/review`, {}), 200);
    h.advance(DAY);
    assert.equal(await noticeClubFlags(h.db, h.config, h.outbox, h.now), 0, 'looked at, nothing new');
    await voidMore(1);
    h.advance(DAY);
    assert.equal(await noticeClubFlags(h.db, h.config, h.outbox, h.now), 1);
    assert.match(flagMails()[2]!.text, new RegExp(`Club № ${serial}: games taken back`));
  });
});

describe('✅ Approve and its trail', () => {
  beforeEach(() => {
    h = spaceHarness({ env: { NEW_CLUB_RATINGS: 'approval' } });
  });

  it('"Approved by The Boss" with the moment: in the answer and on the list', async () => {
    const boss = await siteManagerPerson(h, 'boss@example.com', 'The Boss');
    const olive = await person(h, undefined, 'Olive Owner');
    const club = await createSpace(olive.client, 'Raf Practice Room');
    let row = await rowOf(boss, club.id);
    assert.deepEqual([row.ratingsMode, row.ratingsChangedBy, row.ratingsChangedAt, row.ratingsChangedTo], ['pending', null, null, null]);
    h.advance(HOUR);
    const ok = await boss.client.post(`/admin/spaces/${club.id}/ratings`, { mode: 'counted' });
    expectStatus(ok, 200);
    assert.deepEqual([ok.json.ratingsMode, ok.json.ratingsChangedBy, ok.json.ratingsChangedAt, ok.json.ratingsChangedTo], ['counted', { userId: boss.user.id, name: 'The Boss' }, h.now, 'counted']);
    row = await rowOf(boss, club.id);
    assert.deepEqual([row.ratingsMode, row.ratingsChangedBy, row.ratingsChangedAt, row.ratingsChangedTo], ['counted', { userId: boss.user.id, name: 'The Boss' }, h.now, 'counted']);
    // (the same mode again changes nothing: the trail stays the approval's)
    const at = h.now;
    h.advance(HOUR);
    expectStatus(await boss.client.post(`/admin/spaces/${club.id}/ratings`, { mode: 'counted' }), 200);
    assert.equal((await rowOf(boss, club.id)).ratingsChangedAt, at);
    expectStatus(await boss.client.post(`/admin/spaces/${club.id}/ratings`, { mode: 'excluded' }), 200);
    row = await rowOf(boss, club.id);
    assert.deepEqual([row.ratingsChangedTo, row.ratingsChangedAt], ['excluded', h.now]);
  });
});
