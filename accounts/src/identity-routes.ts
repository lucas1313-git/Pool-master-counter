// 🔐 A player's identity - the routes (2026-12-09, the signed-in night test; the owner's A5 and A6 - the SQL:
// src/player-identity.ts; the contract: docs/clubs-api.md "A player's identity"). Mounted by src/clubs.ts
// (registerClubRoutes), first, so these static paths come before /players/:playerId:
//   POST /players/email/confirm                       a player's new email, confirmed from the link sent to it
//   POST /players/:playerId/claim | not-me            🔗 "Is this you?" - yes (a manager confirms) / no
//   POST /spaces/:spaceId/players/:playerId/link-requests/:userId/confirm | decline   a manager answers it
//   GET  /players/requests                            ⏳ roster requests waiting for my answer (the player, or the owner)
//   POST /players/:playerId/roster-requests/:spaceId/accept | decline
//   POST /players/me/clubs/:spaceId/leave             "Remove me from this roster"
// The rules of spaces.ts hold: nothing about who may do what comes from a body (these take none - `{}`); what the caller
// can't see answers 404; each write re-checks who may in its own SQL.
import type { Hono } from 'hono';
import type { AppEnv, Ctx } from './app.ts';
import type { ClubTools } from './clubs.ts';
import { settleRatings } from './club-ratings.ts';
import { clubsOfPlayer, formatSerial, linkSuggestion, myPlayer } from './club-store.ts';
import { isId, isSpaceId, isWellFormedToken } from './crypto.ts';
import { ApiError, invalidToken, notFound } from './errors.ts';
import {
  answerRosterRequest,
  confirmEmailChange,
  confirmLink,
  declineLink,
  leaveRoster,
  notMe,
  otherClubsOf,
  requestLink,
  rosterRequestsFor,
  setEmailRecently,
} from './player-identity.ts';

export function registerIdentityRoutes(app: Hono<AppEnv, any, any>, t: ClubTools): void {
  const { h } = t;
  const db = (c: Ctx) => h.deps(c).db;
  const now = (c: Ctx) => h.deps(c).now();
  const param = (c: Ctx, name: string) => c.req.param(name) as string | undefined;

  // POST /players/email/confirm { token } - the link sent to a player's new email (verify-email?for=player), its button
  // pressed: the address becomes the player's (A5.2). No session needed - the link proves the mailbox; opening the
  // page alone changes nothing (a mail scanner). 400 invalid_token: used, replaced by a newer change, or expired.
  app.post('/players/email/confirm', async (c) => {
    const body = await t.input(c, ['token']);
    if (!isWellFormedToken(body.token)) throw invalidToken();
    await h.limit(c, ...t.netCheck(c, 'tokenNet'), ['tokenIp', h.ipSubject(c)]);
    const done = await confirmEmailChange(db(c), body.token, now(c));
    if (!done) throw invalidToken();
    return c.json({ ok: true });
  });

  /** The player this account is offered (🔗 "Is this you?") - this one, or 404. */
  async function mySuggestion(c: Ctx, who: Awaited<ReturnType<ClubTools['signedIn']>>) {
    const id = param(c, 'playerId');
    const s = isId(id) ? await linkSuggestion(db(c), who.user) : null;
    if (!s || s.player_id !== id) throw notFound('player');
    return s;
  }

  // POST /players/:playerId/claim {} - "Yes, that's me" (A5.3): a link request a manager of the player's Club confirms
  // on /manage › Players. 202 { linkRequest: { playerId, requestedAt } }. 404: not the player this account is offered.
  app.post('/players/:playerId/claim', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    await t.input(c, []);
    const s = await mySuggestion(c, who);
    if (s.request !== 'pending') {
      await requestLink(db(c), s.player_id, who.user.id, now(c));
      for (const club of await clubsOfPlayer(db(c), s.player_id)) {
        await t.audit(c, { type: 'player_link_requested', spaceId: club.space_id, actorUserId: who.user.id, targetUserId: who.user.id, targetPlayerId: s.player_id });
      }
    }
    return c.json({ linkRequest: { playerId: s.player_id, requestedAt: now(c) } }, 202);
  });

  // POST /players/:playerId/not-me {} - "No, that's not me": the suggestion goes for good. 200 { ok: true }.
  app.post('/players/:playerId/not-me', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    await t.input(c, []);
    const s = await mySuggestion(c, who);
    await notMe(db(c), s.player_id, who.user.id, now(c));
    return c.json({ ok: true });
  });

  // POST /spaces/:spaceId/players/:playerId/link-requests/:userId/confirm | decline {} - a manager (owner or manager) of
  // a Club the player holds a place in answers an account's request - never their own. Confirmed: the account is
  // linked; player_account_linked goes into each of the player's Clubs' Activity. 200 { ok: true }. 404: no such request
  // waiting here; 403: a player of the Club.
  async function answerLink(c: Ctx, confirm: boolean): Promise<Response> {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'members');
    await t.input(c, []);
    const playerId = param(c, 'playerId');
    const userId = param(c, 'userId');
    if (!isId(playerId) || !isId(userId)) throw notFound('request');
    if (userId === who.user.id) throw new ApiError(403, 'cannot_decide_own_request', 'Someone else has to answer your own request.');
    const input = { spaceId: a.space.id, playerId, userId, actor: a.actor, now: now(c) };
    const via = t.viaSiteManager(a, 'members');
    if (!confirm) {
      if (!(await declineLink(db(c), input))) throw notFound('request');
      await t.audit(c, { type: 'player_link_declined', spaceId: a.space.id, actorUserId: who.user.id, viaSiteManager: via, targetUserId: userId, targetPlayerId: playerId });
      return c.json({ ok: true });
    }
    // (whoever set this player's email in the last 30 days doesn't also link the account at that address - another
    // manager, the owner or a super manager does: 2026-12-10, closing the last of the night test's A5 gap - a manager of
    // every Club of a player with no games and no account typing his sock puppet's address, confirming it from its
    // mailbox, then approving its link himself)
    if (!a.actor.siteManager && (await setEmailRecently(db(c), playerId, who.user.id, now(c)))) {
      throw new ApiError(403, 'forbidden', "You set this player's email: another manager, the owner or a super manager confirms this link.");
    }
    if (!(await confirmLink(db(c), input))) throw notFound('request');
    for (const club of await clubsOfPlayer(db(c), playerId)) {
      await t.audit(c, { type: 'player_account_linked', spaceId: club.space_id, actorUserId: who.user.id, viaSiteManager: via && club.space_id === a.space.id, targetUserId: userId, targetPlayerId: playerId });
    }
    return c.json({ ok: true });
  }
  app.post('/spaces/:spaceId/players/:playerId/link-requests/:userId/confirm', (c) => answerLink(c, true));
  app.post('/spaces/:spaceId/players/:playerId/link-requests/:userId/decline', (c) => answerLink(c, false));

  // GET /players/requests - ⏳ the roster requests waiting for my answer (A6.1): as the player myself ("Raf wants to add
  // you to Le Bar du Coin": as "player", playerName null) and as the owner of a Club where an unlinked player plays (as
  // "owner": her name in my Club). Each: { spaceId, clubName, serial (the Club asking), playerId, playerName,
  // requestedBy: { name }, requestedAt, as }.
  app.get('/players/requests', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const rows = await rosterRequestsFor(db(c), who.user.id);
    return c.json({
      rosterRequests: rows.map((r) => ({
        spaceId: r.space_id,
        clubName: r.space_name,
        serial: formatSerial(r.serial),
        playerId: r.player_id,
        playerName: r.as_player === 1 ? null : r.player_name,
        requestedBy: { name: r.requested_by_name },
        requestedAt: r.pending_since,
        as: r.as_player === 1 ? 'player' : 'owner',
      })),
    });
  });

  // POST /players/:playerId/roster-requests/:spaceId/accept | decline {} - the player (if linked) or the owner of a Club
  // she plays in answers. Accepted: she's on that roster, her games there count (recounted, ratings worked out again);
  // declined: off it for good. Written into the asking Club's Activity and each of her own Clubs'. 200 { ok: true,
  // ratingsPending }. 404: no request of yours to answer.
  async function answerRoster(c: Ctx, accept: boolean): Promise<Response> {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    await t.input(c, []);
    const playerId = param(c, 'playerId');
    const spaceId = param(c, 'spaceId');
    if (!isId(playerId) || !isSpaceId(spaceId)) throw notFound('request');
    const d = h.deps(c);
    const by = await answerRosterRequest(d.db, { spaceId, playerId, actor: who.actor, accept, now: d.now() });
    if (!by) throw notFound('request');
    const type = accept ? 'roster_request_accepted' : 'roster_request_declined';
    await t.audit(c, { type, spaceId, actorUserId: who.user.id, targetPlayerId: playerId, detail: by });
    for (const other of await otherClubsOf(d.db, playerId, spaceId)) {
      await t.audit(c, { type, spaceId: other, actorUserId: who.user.id, targetPlayerId: playerId, detail: `from:${spaceId}` });
    }
    const settled = await settleRatings(d.db, d.now());
    return c.json({ ok: true, ratingsPending: !settled.done });
  }
  app.post('/players/:playerId/roster-requests/:spaceId/accept', (c) => answerRoster(c, true));
  app.post('/players/:playerId/roster-requests/:spaceId/decline', (c) => answerRoster(c, false));

  // POST /players/me/clubs/:spaceId/leave {} - "Remove me from this roster" (A6.4): my player off the roster of a Club
  // I'm not a member of (my games there stay, as with any roster removal; put back on, I'm asked again). Audited in that
  // Club. 200 { ok: true }. 404: no place of mine there to leave (or I'm a member: leave the Club itself).
  app.post('/players/me/clubs/:spaceId/leave', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    await t.input(c, []);
    const spaceId = param(c, 'spaceId');
    if (!isSpaceId(spaceId) || !(await myPlayer(db(c), who.user.id))) throw notFound('player');
    const playerId = await leaveRoster(db(c), { spaceId, userId: who.user.id, now: now(c) });
    if (!playerId) throw notFound('player');
    await t.audit(c, { type: 'club_player_left', spaceId, actorUserId: who.user.id, targetUserId: who.user.id, targetPlayerId: playerId });
    return c.json({ ok: true });
  });
}
