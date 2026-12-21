// 🌙 The end of the evening's routes (2026-12-09, the signed-in night test - the owner's B3, D1, D2, D3, D4; contract:
// docs/clubs-api.md "the end of the evening"). Registered by src/clubs.ts before its own (the static /players/me/...
// paths before /players/:playerId):
//   GET  /spaces/:spaceId/sessions/:sessionId/night     a night as the server counted it, its later changes, its emails
//   POST /spaces/:spaceId/sessions/:sessionId/email     📧 the night's results to the Club's players (and a copy to me)
//   GET  /spaces/:spaceId/sessions/:sessionId/night/texts   📱 who gets it, with their phone - to text it from mine
//   GET  /players/me/nights, /players/me/notices        🌙 "Your last night"; the 👤 menu's dot and line
//   GET|POST /players/me/emails                         my "Your night at" and digest emails, on or off
//   POST /players/me/clubs/:spaceId/report              🔔 the Club's results by email, for my own place there
//   GET  /players/me/changes, POST .../seen, POST .../:changeId/dispute   "Changes to my record", 🚩 This is wrong
// Closing a night (POST .../sessions/:id/update), ✏️ Change winner and the take-back hooks stay with their neighbours in
// src/clubs.ts. Nothing about who may comes from a body; names are read for those who may see them, never emailed.
import type { Hono } from 'hono';
import type { AppEnv, Ctx } from './app.ts';
import { isId, newId } from './crypto.ts';
import { ApiError, notFound } from './errors.ts';
import { findSession, formatSerial, myPlayer, shortName } from './club-store.ts';
import { optionalBool } from './club-validate.ts';
import { nightResultsEmail } from './email.ts';
import {
  claimNightMail,
  emailPrefs,
  myNights,
  nightChangeList,
  nightCounts,
  nightMailLog,
  nightPlayers,
  nightRecipients,
  recipientPhones,
  sessionJson,
  setEmailPrefs,
  setReportEmailByPlayer,
} from './nights.ts';
import { disputeChange, listChanges, RECORD_CHANGES_MS, unseenChanges } from './record-changes.ts';
import type { ClubTools } from './clubs.ts';

export function registerNightRoutes(app: Hono<AppEnv, any, any>, t: ClubTools): void {
  const { h } = t;
  const db = (c: Ctx) => h.deps(c).db;
  const now = (c: Ctx) => h.deps(c).now();
  const param = (c: Ctx, name: string) => c.req.param(name) as string | undefined;

  /** The Club's session in the path - or 404 (another Club's looks like none). */
  async function sessionOf(c: Ctx, spaceId: string) {
    const id = param(c, 'sessionId');
    const s = isId(id) ? await findSession(db(c), spaceId, id) : null;
    if (!s) throw notFound('session');
    return s;
  }
  /**
   * 🔔 Who of them (2026-12-21, the owner: "only people that played that session" or all "opted in report" ... "a club
   * admin privilege and upper"): "played" - the night's players alone, for the owner, managers and super managers (403
   * otherwise); "all" or none - everyone with 🔔 report on, as before. Anything else: 400.
   */
  function playedOnly(a: Parameters<typeof t.can>[0], scope: unknown): boolean {
    if (scope === undefined || scope === null || scope === '' || scope === 'all') return false;
    if (scope !== 'played') throw new ApiError(400, 'invalid_input', 'scope: "played" or "all".', { field: 'scope' });
    t.need(a, 'members');
    return true;
  }

  // GET /spaces/:spaceId/sessions/:sessionId/night - 🌙 the night as the server counted it (B3, D1): each player's
  // games, wins, losses, races won, rating before → after and best streak (names on the roster now); what changed after
  // it was closed, with why (who: for the owner, managers and super managers); the results emails sent; how many players
  // would get one now, and who - their roster names, never an address (for those who may send it: the Day Report's 🏛
  // Email the Club shows them before sending - 2026-12-21, the owner: "before sending I would like to see the list of
  // recipients"). Members.
  app.get('/spaces/:spaceId/sessions/:sessionId/night', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'read');
    const s = await sessionOf(c, a.space.id);
    const seesPeople = t.can(a, 'members');
    const changes = await nightChangeList(db(c), s.id);
    return c.json({
      session: sessionJson(s),
      games: (await nightCounts(db(c), s.id)).games,
      players: await nightPlayers(db(c), a.space.id, s.id),
      changes: changes.map((x) => ({
        kind: x.kind,
        at: x.created_at,
        by: seesPeople && x.actor_user_id ? { userId: x.actor_user_id, name: shortName(x.actor_name, x.actor_email) } : null,
        reason: x.reason,
        gameId: x.game_id,
      })),
      emailed: await nightMailLog(db(c), s.id),
      ...(await (async () => {
        if (!t.can(a, 'games')) return { recipients: null, recipientNames: null };
        const list = await nightRecipients(db(c), a.space.id, s.id, { playedOnly: playedOnly(a, c.req.query('scope')) });
        return { recipients: list.length, recipientNames: list.map((r) => r.name).sort((x, y) => x.localeCompare(y)) };
      })()),
    });
  });

  // GET /spaces/:spaceId/sessions/:sessionId/night/texts - 📱 Text the Club (2026-12-21, the owner: "you made it for
  // email but I need to send text as well" - texts from their own phone, not the server's): the night's recipients (the
  // results email's - nightRecipients) with the phone on their account, for the owner and managers (the sign-up's
  // notice: "Your Clubs' owners and managers see your email and phone to reach you") - those without one by name. Each
  // read kept in the Club's Activity (night_phones_read - never the numbers). 200 { recipients [{ playerId, name,
  // phone }], noPhone [names] }.
  app.get('/spaces/:spaceId/sessions/:sessionId/night/texts', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'members');
    const s = await sessionOf(c, a.space.id);
    const list = await nightRecipients(db(c), a.space.id, s.id, { playedOnly: playedOnly(a, c.req.query('scope')) });
    const phones = await recipientPhones(db(c), list.map((r) => r.userId));
    await t.audit(c, { type: 'night_phones_read', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: t.viaSiteManager(a, 'members'), detail: `session:${s.id}` });
    const byName = (x: string, y: string) => x.localeCompare(y);
    return c.json({
      recipients: list.filter((r) => phones.has(r.userId)).map((r) => ({ playerId: r.playerId, name: r.name, phone: phones.get(r.userId)! })).sort((x, y) => byName(x.name, y.name)),
      noPhone: list.filter((r) => !phones.has(r.userId)).map((r) => r.name).sort(byName),
    });
  });

  // POST /spaces/:spaceId/sessions/:sessionId/email { copyToMe?, scope? } - 📧 Email the night's results (D1.2): sent by this
  // server to the Club's players who get them (src/nights.ts nightRecipients) - the night's counts, their own, the
  // Club's number and a link; nothing anyone typed. Once in 10 minutes a night (429 + retryAfter). The owner, managers
  // and game starters (the board's 🌙 End night). 200 { sent, copy }.
  app.post('/spaces/:spaceId/sessions/:sessionId/email', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'games');
    const body = await t.input(c, ['copyToMe', 'scope']);
    const copy = optionalBool(body, 'copyToMe') ?? false;
    const only = playedOnly(a, body.scope);
    const s = await sessionOf(c, a.space.id);
    const d = h.deps(c);
    const counts = await nightCounts(d.db, s.id);
    if (counts.games === 0) throw new ApiError(409, 'conflict', 'This night has no game to send yet.');
    const recipients = await nightRecipients(d.db, a.space.id, s.id, { playedOnly: only });
    const claimed = await claimNightMail(d.db, { sessionId: s.id, spaceId: a.space.id, actor: a.actor, now: d.now() });
    if (claimed === null) {
      t.need(await t.access(c, who), 'games');
      throw t.raced();
    }
    if (!claimed.ok) {
      throw new ApiError(429, 'rate_limited', "The night's results went out less than 10 minutes ago. Please wait a little.", { retryAfter: claimed.retryAfter });
    }
    const players = new Map((await nightPlayers(d.db, a.space.id, s.id)).map((p) => [p.playerId, p]));
    const serial = formatSerial(a.space.serial);
    const manageLink = `${d.config.appOrigin}/manage?club=${encodeURIComponent(a.space.id)}&show=tonight&session=${encodeURIComponent(s.id)}`;
    const me = copy ? await myPlayer(d.db, who.user.id) : null;
    const numbers = (playerId: string | null | undefined) => {
      const p = playerId ? players.get(playerId) : undefined;
      return p ? { games: p.games, wins: p.wins, losses: p.losses, racesWon: p.racesWon, ratingBefore: p.ratingBefore, ratingAfter: p.ratingAfter, bestStreak: p.bestStreak } : null;
    };
    await t.audit(c, { type: 'night_emailed', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: t.viaSiteManager(a, 'games'), detail: `session:${s.id}` });
    const copyTo = copy ? who.user.email.toLowerCase() : null;
    h.afterAnswer(c, 'sending email', async () => {
      for (const r of recipients) {
        if (r.email === copyTo) continue; // (the copy below is theirs)
        const link = r.member ? manageLink : `${d.config.appOrigin}/account#last-night`;
        await d.email.send(nightResultsEmail(r.email, link, { serial, day: s.day, games: counts.games, players: counts.players, mine: numbers(r.playerId) }));
      }
      if (copyTo) await d.email.send(nightResultsEmail(copyTo, manageLink, { serial, day: s.day, games: counts.games, players: counts.players, mine: numbers(me?.id) }));
    });
    return c.json({ sent: recipients.filter((r) => r.email !== copyTo).length, copy });
  });

  // ---- my own player ----

  /** The player linked to my account (or null). */
  async function mine(c: Ctx, userId: string) {
    return myPlayer(db(c), userId);
  }

  // GET /players/me/nights?limit=1..10 - 🌙 "Your last night" (D3.3): my latest nights - the Club, the day, my numbers
  // and my games of it. { player: null, nights: [] } with no player linked.
  app.get('/players/me/nights', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const p = await mine(c, who.user.id);
    if (!p) return c.json({ player: null, nights: [] });
    const limit = t.queryInt(c, 'limit', 1, 1, 10);
    return c.json({ player: { playerId: p.id }, nights: await myNights(db(c), p.id, limit, true) });
  });

  // GET /players/me/notices - the 👤 menu on the board: how many lines of "Changes to my record" are new to me (its dot),
  // and my last night (its line).
  app.get('/players/me/notices', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const p = await mine(c, who.user.id);
    if (!p) return c.json({ unseenChanges: 0, lastNight: null });
    const prefs = await emailPrefs(db(c), who.user.id);
    const unseen = await unseenChanges(db(c), { playerId: p.id, userId: who.user.id, since: now(c) - RECORD_CHANGES_MS, seenAt: prefs.changesSeenAt });
    return c.json({ unseenChanges: unseen, lastNight: (await myNights(db(c), p.id, 1, false))[0] ?? null });
  });

  // GET /players/me/emails, POST /players/me/emails { nightEmail?, changesEmail? } - my own emails (D3.2, D4): "Your
  // night at ..." after each night, the daily digest of changes to my record - on unless I turn them off.
  app.get('/players/me/emails', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const prefs = await emailPrefs(db(c), who.user.id);
    return c.json({ nightEmail: prefs.nightEmail, changesEmail: prefs.changesEmail });
  });
  app.post('/players/me/emails', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const body = await t.input(c, ['nightEmail', 'changesEmail']);
    await setEmailPrefs(db(c), who.user.id, { nightEmail: optionalBool(body, 'nightEmail'), changesEmail: optionalBool(body, 'changesEmail') }, now(c));
    const prefs = await emailPrefs(db(c), who.user.id);
    return c.json({ nightEmail: prefs.nightEmail, changesEmail: prefs.changesEmail });
  });

  // POST /players/me/clubs/:spaceId/report { on } - 🔔 "Send me the day's report" (D2.1): the Club's results by email for
  // my own place in that Club (a manager may not turn it back on once I turned it off). 200 { reportEmail }. 404: no
  // place of mine there.
  app.post('/players/me/clubs/:spaceId/report', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const body = await t.input(c, ['on']);
    const on = optionalBool(body, 'on');
    if (on === null) throw new ApiError(400, 'invalid_input', 'on is true or false.', { field: 'on' });
    const p = await mine(c, who.user.id);
    const spaceId = param(c, 'spaceId');
    if (!p || !spaceId || !(await setReportEmailByPlayer(db(c), { spaceId, playerId: p.id, on }))) throw notFound('Club');
    return c.json({ reportEmail: on });
  });

  // GET /players/me/changes - "Changes to my record" (D4; the server base of 2026-12-09 had take-backs and put-backs):
  // every line of my player's in the last 60 days, newest first - its Club, who did it (their name) and why, the game or
  // what else it points at (detail), whether it's new to me and whether I said "🚩 This is wrong". { player: null,
  // changes: [], unseen: 0, seenAt: null } with no player linked.
  app.get('/players/me/changes', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const p = await mine(c, who.user.id);
    if (!p) return c.json({ player: null, changes: [], unseen: 0, seenAt: null });
    const prefs = await emailPrefs(db(c), who.user.id);
    const since = now(c) - RECORD_CHANGES_MS;
    const changes = await listChanges(db(c), { playerId: p.id, userId: who.user.id, since, limit: 200, seenAt: prefs.changesSeenAt });
    const unseen = await unseenChanges(db(c), { playerId: p.id, userId: who.user.id, since, seenAt: prefs.changesSeenAt });
    return c.json({ player: { playerId: p.id }, changes, unseen, seenAt: prefs.changesSeenAt });
  });

  // POST /players/me/changes/seen {} - I looked at them: the dot on 👤 My account goes until something new comes.
  app.post('/players/me/changes/seen', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    await t.input(c, []);
    await setEmailPrefs(db(c), who.user.id, { changesSeenAt: now(c) }, now(c));
    return c.json({ ok: true, seenAt: now(c) });
  });

  // POST /players/me/changes/:changeId/dispute {} - 🚩 This is wrong (D4): kept once per line, raising the
  // 'player_disputes' flag on the line's Club for the super managers (src/club-flags.ts), with a record_disputed line in
  // its Activity. 404: not a line of mine.
  app.post('/players/me/changes/:changeId/dispute', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    await t.input(c, []);
    const raw = param(c, 'changeId') ?? '';
    const p = await mine(c, who.user.id);
    if (!p || !/^[1-9]\d{0,14}$/.test(raw)) throw notFound('change');
    const done = await disputeChange(db(c), { id: newId(), changeId: Number(raw), playerId: p.id, userId: who.user.id, now: now(c) });
    if (!done) throw notFound('change');
    if (done.created) await t.audit(c, { type: 'record_disputed', spaceId: done.spaceId, actorUserId: who.user.id, targetPlayerId: p.id, detail: `change:${raw}` });
    return c.json({ ok: true, disputed: true });
  });
}
