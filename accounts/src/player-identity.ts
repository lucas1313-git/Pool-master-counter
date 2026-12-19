// 🔐 A player's identity, guarded (2026-12-09, the signed-in night test: a cheating manager, "Raf", took over a player's
// identity by changing her email to his sock puppet's address - whose GET /players/me then linked itself to her whole
// history - and pulled players from other Clubs into his own without asking them; typing an email also showed another
// Club and a rating). The owner's A5 and A6, the SQL behind them (migration 0012; the routes: src/clubs.ts and
// src/identity-routes.ts; the contract: docs/clubs-api.md "A player's identity"):
//   * contact changes - a played or linked player's email and phone are the owner's (of every Club they play in) to
//     change; a new email waits for the link sent to it, the old address is told; each change kept, masked, for the
//     Activity line (never a contact detail in space_events);
//   * 🔗 link requests - an account is never linked to a player because a manager typed its address: it asks ("Is this
//     you?"), a manager of the player's Club confirms. (Safe exceptions, the owner's B5: a NEW player made with the
//     address of an account already in the Club; a member given a new roster name with no player of their own yet.)
//   * ⏳ roster requests - a player of a Club the adder doesn't manage joins the roster once she (if linked) or that
//     Club's owner accepts; until then her games there don't count and the Club isn't one she "plays in";
//   * "Remove me from this roster" - a linked player takes herself off a Club she never joined.
import { newId, newToken, sha256Hex } from './crypto.ts';
import type { SqlDatabase, SqlStatement } from './db.ts';
import { detailId } from './event-detail.ts';
import type { EventOut } from './event-extras.ts';
import { formatSerial, heldPlace, recountStatements } from './club-store.ts';
import type { Actor } from './space-store.ts';

/** How long a new email's confirmation link works ("a few days"). */
export const EMAIL_CHANGE_TTL_MS = 3 * 24 * 60 * 60 * 1000;

function changes(result: unknown): number {
  const meta = (result as { meta?: { changes?: unknown } } | null | undefined)?.meta;
  return typeof meta?.changes === 'number' ? meta.changes : 0;
}

// ---- masks: what the Activity line and the answers say of an address or a number ---------------

/** "kayla@example.com" → "k***@example.com" (the first character, the domain). */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const at = email.lastIndexOf('@');
  const first = Array.from(email)[0] ?? '';
  return at < 1 ? '***' : `${first}***${email.slice(at)}`;
}

/** "+15145550101" → "•••• 0101" (its last four digits). */
export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  return `•••• ${digits.slice(-4)}`;
}

// ---- who a player is to the others --------------------------------------------------------------

/** Any game with them - counted or not, voided or not (A5.1: "already has games"). */
export async function hasGames(db: SqlDatabase, playerId: string): Promise<boolean> {
  return (await db.prepare('SELECT 1 AS x FROM game_players WHERE player_id = ?1 LIMIT 1').bind(playerId).first<{ x: number }>()) !== null;
}

/** The live Clubs, other than `spaceId`, where the player holds a place (heldPlace) and this user is neither owner nor manager. */
export async function clubsNotManagedBy(db: SqlDatabase, userId: string, playerId: string, spaceId: string): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT cp.space_id FROM club_players cp JOIN spaces s ON s.id = cp.space_id AND s.deleted_at IS NULL
       WHERE cp.player_id = ?1 AND cp.space_id <> ?3 AND ${heldPlace('cp')}
         AND NOT EXISTS (SELECT 1 FROM space_members m WHERE m.space_id = cp.space_id AND m.user_id = ?2 AND m.role IN ('owner', 'manager'))
       ORDER BY cp.added_at LIMIT 50`,
    )
    .bind(playerId, userId, spaceId)
    .all<{ space_id: string }>();
  return results.map((r) => r.space_id);
}

/** The live Clubs, other than `spaceId`, where the player holds a place - the ones a roster request's Activity goes to. */
export async function otherClubsOf(db: SqlDatabase, playerId: string, spaceId: string): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT cp.space_id FROM club_players cp JOIN spaces s ON s.id = cp.space_id AND s.deleted_at IS NULL
       WHERE cp.player_id = ?1 AND cp.space_id <> ?2 AND ${heldPlace('cp')} ORDER BY cp.added_at LIMIT 20`,
    )
    .bind(playerId, spaceId)
    .all<{ space_id: string }>();
  return results.map((r) => r.space_id);
}

/**
 * The player "a player with this email (or phone) exists" means, for "ask to add them?" (A6.3): anywhere, by the
 * address a manager entered or the linked account's confirmed one, or by the phone a manager entered; holding a place
 * in a live Club; not merged, not in the Graveyard. One matching both first, then the oldest.
 */
export async function askablePlayer(db: SqlDatabase, email: string | null, phone: string | null): Promise<string | null> {
  if (!email && !phone) return null;
  const row = await db
    .prepare(
      `SELECT p.id FROM players p LEFT JOIN users u ON u.id = p.user_id AND u.email_verified_at IS NOT NULL
       WHERE p.merged_into IS NULL AND NOT EXISTS (SELECT 1 FROM player_graveyard pg WHERE pg.player_id = p.id)
         AND ((?1 IS NOT NULL AND (p.email_norm = ?1 OR u.email = ?1)) OR (?2 IS NOT NULL AND p.phone_norm = ?2))
         AND EXISTS (SELECT 1 FROM club_players cp JOIN spaces s ON s.id = cp.space_id AND s.deleted_at IS NULL WHERE cp.player_id = p.id AND ${heldPlace('cp')})
       ORDER BY ((?1 IS NOT NULL AND (p.email_norm = ?1 OR u.email = ?1)) + (?2 IS NOT NULL AND p.phone_norm = ?2)) DESC, p.created_at, p.id
       LIMIT 1`,
    )
    .bind(email, phone)
    .first<{ id: string }>();
  return row?.id ?? null;
}

/**
 * Whether some player the caller can't see has this email or this phone (A6.3: "a player with this email exists - ask
 * to add them?" - never who, where, their rating or contact details). `seen`: the candidates the caller does see.
 */
export async function unseenMatches(db: SqlDatabase, email: string | null, phone: string | null, seen: string[]): Promise<{ email: boolean; phone: boolean }> {
  if (!email && !phone) return { email: false, phone: false };
  const row = await db
    .prepare(
      `SELECT
         EXISTS (SELECT 1 FROM players p LEFT JOIN users u ON u.id = p.user_id AND u.email_verified_at IS NOT NULL
                 WHERE ?1 IS NOT NULL AND (p.email_norm = ?1 OR u.email = ?1) AND p.merged_into IS NULL
                   AND p.id NOT IN (SELECT j.value FROM json_each(?3) AS j)
                   AND NOT EXISTS (SELECT 1 FROM player_graveyard pg WHERE pg.player_id = p.id)
                   AND EXISTS (SELECT 1 FROM club_players cp JOIN spaces s ON s.id = cp.space_id AND s.deleted_at IS NULL WHERE cp.player_id = p.id AND ${heldPlace('cp')})) AS by_email,
         EXISTS (SELECT 1 FROM players p
                 WHERE ?2 IS NOT NULL AND p.phone_norm = ?2 AND p.merged_into IS NULL
                   AND p.id NOT IN (SELECT j.value FROM json_each(?3) AS j)
                   AND NOT EXISTS (SELECT 1 FROM player_graveyard pg WHERE pg.player_id = p.id)
                   AND EXISTS (SELECT 1 FROM club_players cp JOIN spaces s ON s.id = cp.space_id AND s.deleted_at IS NULL WHERE cp.player_id = p.id AND ${heldPlace('cp')})) AS by_phone`,
    )
    .bind(email, phone, JSON.stringify(seen))
    .first<{ by_email: number; by_phone: number }>();
  return { email: row?.by_email === 1, phone: row?.by_phone === 1 };
}

// ---- 📧 contact changes (A5.2, A5.4) ----------------------------------------------------------

export interface ContactChangeRow {
  id: string;
  player_id: string;
  space_id: string | null;
  kind: 'email' | 'phone';
  old_masked: string | null;
  new_masked: string | null;
  requested_at: number;
  expires_at: number | null;
  applied_at: number | null;
  cancelled_at: number | null;
}

// (a new email waiting for its link, replaced by a newer change or a removal: its link no longer applies)
function cancelWaitingEmail(db: SqlDatabase, playerId: string, now: number): SqlStatement {
  return db
    .prepare(
      `UPDATE player_contact_changes SET cancelled_at = ?2, new_value = NULL, token_hash = NULL
       WHERE player_id = ?1 AND kind = 'email' AND applied_at IS NULL AND cancelled_at IS NULL`,
    )
    .bind(playerId, now);
}

/**
 * A phone changed - or an email removed - at once (there's no SMS to confirm a number with; a removal needs nobody's
 * link), kept as a change for the Activity line (masked). The route has checked who may. Its id.
 */
export async function applyContactNow(
  db: SqlDatabase,
  input: { playerId: string; spaceId: string; kind: 'email' | 'phone'; oldValue: string | null; newValue: string | null; actorId: string; now: number },
): Promise<string> {
  const id = newId();
  const mask = input.kind === 'email' ? maskEmail : maskPhone;
  const column = input.kind === 'email' ? 'email_norm' : 'phone_norm';
  await db.batch([
    db.prepare(`UPDATE players SET ${column} = ?2, updated_at = ?3 WHERE id = ?1 AND merged_into IS NULL`).bind(input.playerId, input.newValue, input.now),
    ...(input.kind === 'email' ? [cancelWaitingEmail(db, input.playerId, input.now)] : []),
    db
      .prepare(
        `INSERT INTO player_contact_changes (id, player_id, space_id, kind, new_value, old_masked, new_masked, token_hash, requested_by, requested_at, expires_at, applied_at, cancelled_at)
         VALUES (?1, ?2, ?3, ?4, NULL, ?5, ?6, NULL, ?7, ?8, NULL, ?8, NULL)`,
      )
      .bind(id, input.playerId, input.spaceId, input.kind, mask(input.oldValue), mask(input.newValue), input.actorId, input.now),
  ]);
  return id;
}

/**
 * A new email for a player, waiting for the link sent to it (A5.2): kept with its token's hash, who asked and until
 * when; an earlier one still waiting is replaced. The players row is untouched until confirmEmailChange. Its id and the
 * token (for the link - never stored).
 */
export async function requestEmailChange(
  db: SqlDatabase,
  input: { playerId: string; spaceId: string; oldEmail: string | null; newEmail: string; actorId: string; now: number },
): Promise<{ id: string; token: string; expiresAt: number }> {
  const id = newId();
  const token = newToken();
  const expiresAt = input.now + EMAIL_CHANGE_TTL_MS;
  await db.batch([
    cancelWaitingEmail(db, input.playerId, input.now),
    db
      .prepare(
        `INSERT INTO player_contact_changes (id, player_id, space_id, kind, new_value, old_masked, new_masked, token_hash, requested_by, requested_at, expires_at, applied_at, cancelled_at)
         VALUES (?1, ?2, ?3, 'email', ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL, NULL)`,
      )
      .bind(id, input.playerId, input.spaceId, input.newEmail, maskEmail(input.oldEmail), maskEmail(input.newEmail), sha256Hex(token), input.actorId, input.now, expiresAt),
  ]);
  return { id, token, expiresAt };
}

/** The link opened and confirmed: the new email becomes the player's. Null when the link is no good (used, replaced, expired). */
export async function confirmEmailChange(db: SqlDatabase, token: string, now: number): Promise<{ playerId: string; spaceId: string | null } | null> {
  const row = await db
    .prepare(
      `SELECT id, player_id, space_id FROM player_contact_changes
       WHERE token_hash = ?1 AND kind = 'email' AND applied_at IS NULL AND cancelled_at IS NULL AND expires_at > ?2 AND new_value IS NOT NULL`,
    )
    .bind(sha256Hex(token), now)
    .first<{ id: string; player_id: string; space_id: string | null }>();
  if (!row) return null;
  const waiting = `SELECT 1 FROM player_contact_changes c WHERE c.id = ?1 AND c.applied_at IS NULL AND c.cancelled_at IS NULL AND c.expires_at > ?3`;
  const [, done] = await db.batch([
    db
      .prepare(
        `UPDATE players SET email_norm = (SELECT c.new_value FROM player_contact_changes c WHERE c.id = ?1), updated_at = ?3
         WHERE id = ?2 AND merged_into IS NULL AND EXISTS (${waiting})`,
      )
      .bind(row.id, row.player_id, now),
    db
      .prepare(
        `UPDATE player_contact_changes SET applied_at = ?3, new_value = NULL, token_hash = NULL
         WHERE id = ?1 AND applied_at IS NULL AND cancelled_at IS NULL AND expires_at > ?3
           AND EXISTS (SELECT 1 FROM players p WHERE p.id = ?2 AND p.merged_into IS NULL)`,
      )
      .bind(row.id, row.player_id, now),
  ]);
  return changes(done) >= 1 ? { playerId: row.player_id, spaceId: row.space_id } : null;
}

/** The new emails still waiting for their link, per player: masked, and until when. */
export async function waitingEmailsOf(db: SqlDatabase, playerIds: string[], now: number): Promise<Map<string, { to: string | null; expiresAt: number }>> {
  const out = new Map<string, { to: string | null; expiresAt: number }>();
  if (!playerIds.length) return out;
  const { results } = await db
    .prepare(
      `SELECT player_id, new_masked, expires_at FROM player_contact_changes
       WHERE kind = 'email' AND applied_at IS NULL AND cancelled_at IS NULL AND expires_at > ?2
         AND player_id IN (SELECT j.value FROM json_each(?1) AS j)`,
    )
    .bind(JSON.stringify(playerIds), now)
    .all<{ player_id: string; new_masked: string | null; expires_at: number }>();
  for (const r of results) out.set(r.player_id, { to: r.new_masked, expiresAt: r.expires_at });
  return out;
}

// ---- 🔗 "Is this you?" link requests (A5.3) ---------------------------------------------------

/** The account asks to be linked to the player (the route has checked it's this account's suggestion). */
export async function requestLink(db: SqlDatabase, playerId: string, userId: string, now: number): Promise<void> {
  await db
    .prepare(
      `INSERT INTO player_link_requests (player_id, user_id, status, requested_at) VALUES (?1, ?2, 'pending', ?3)
       ON CONFLICT (player_id, user_id) DO NOTHING`,
    )
    .bind(playerId, userId, now)
    .run();
}

/** "No, that's not me": the suggestion goes, for good. */
export async function notMe(db: SqlDatabase, playerId: string, userId: string, now: number): Promise<void> {
  await db
    .prepare(
      `INSERT INTO player_link_requests (player_id, user_id, status, requested_at, decided_at, decided_by) VALUES (?1, ?2, 'not_me', ?3, ?3, ?2)
       ON CONFLICT (player_id, user_id) DO UPDATE SET status = 'not_me', decided_at = ?3, decided_by = ?2`,
    )
    .bind(playerId, userId, now)
    .run();
}

export interface LinkRequestRow {
  player_id: string;
  user_id: string;
  name: string | null;
  email: string;
  requested_at: number;
}

/** The link requests waiting for the players a Club holds - for its owner and managers (/manage › Players). */
export async function linkRequestsIn(db: SqlDatabase, spaceId: string): Promise<LinkRequestRow[]> {
  const { results } = await db
    .prepare(
      `SELECT lr.player_id, lr.user_id, u.name, u.email, lr.requested_at
       FROM player_link_requests lr JOIN users u ON u.id = lr.user_id AND u.email_verified_at IS NOT NULL AND u.disabled_at IS NULL
       JOIN club_players cp ON cp.space_id = ?1 AND cp.player_id = lr.player_id AND ${heldPlace('cp')}
       JOIN players p ON p.id = lr.player_id AND p.user_id IS NULL AND p.merged_into IS NULL
       WHERE lr.status = 'pending' ORDER BY lr.requested_at LIMIT 200`,
    )
    .bind(spaceId)
    .all<LinkRequestRow>();
  return results;
}

// (the caller decides for the Club ?3 as its owner or a manager - or ?4 = 1, a super manager -, the player holds a place
// there, the Club is live, and the account asking isn't the caller's own)
const LINK_DECIDER = `EXISTS (SELECT 1 FROM spaces ls WHERE ls.id = ?3 AND ls.deleted_at IS NULL)
  AND EXISTS (SELECT 1 FROM club_players lc WHERE lc.space_id = ?3 AND lc.player_id = ?1 AND lc.pending_since IS NULL AND lc.left_at IS NULL)
  AND (?4 = 1 OR EXISTS (SELECT 1 FROM space_members lm WHERE lm.space_id = ?3 AND lm.user_id = ?5 AND lm.role IN ('owner', 'manager')))
  AND ?2 <> ?5`;

/**
 * A manager of one of the player's Clubs confirms an account's request: the account is linked (if neither has a link
 * by now), the request is 'linked', the account's and the player's other requests are answered. False when that no
 * longer stands (answered, linked meanwhile, the caller's role gone).
 */
/** Whether this user set the player's email (a change applied, by them) in the last 30 days - see the link route. */
export async function setEmailRecently(db: SqlDatabase, playerId: string, userId: string, now: number): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS x FROM player_contact_changes WHERE player_id = ?1 AND kind = 'email' AND requested_by = ?2
         AND applied_at IS NOT NULL AND applied_at >= ?3 LIMIT 1`,
    )
    .bind(playerId, userId, now - 30 * 24 * 60 * 60 * 1000)
    .first<{ x: number }>();
  return row !== null;
}

export async function confirmLink(db: SqlDatabase, input: { spaceId: string; playerId: string; userId: string; actor: Actor; now: number }): Promise<boolean> {
  const { spaceId, playerId, userId, actor, now } = input;
  const sm = actor.siteManager ? 1 : 0;
  const [linked] = await db.batch([
    db
      .prepare(
        `UPDATE players SET user_id = ?2, updated_at = ?6
         WHERE id = ?1 AND user_id IS NULL AND merged_into IS NULL
           AND NOT EXISTS (SELECT 1 FROM players o WHERE o.user_id = ?2)
           AND EXISTS (SELECT 1 FROM player_link_requests lr WHERE lr.player_id = ?1 AND lr.user_id = ?2 AND lr.status = 'pending')
           AND EXISTS (SELECT 1 FROM users u WHERE u.id = ?2 AND u.email_verified_at IS NOT NULL AND u.disabled_at IS NULL)
           AND ${LINK_DECIDER}`,
      )
      .bind(playerId, userId, spaceId, sm, actor.userId, now),
    db
      .prepare(
        `UPDATE player_link_requests SET status = CASE WHEN player_id = ?1 AND user_id = ?2 THEN 'linked' ELSE 'declined' END, decided_at = ?4, decided_by = ?3
         WHERE (player_id = ?1 OR user_id = ?2) AND status = 'pending' AND EXISTS (SELECT 1 FROM players p WHERE p.id = ?1 AND p.user_id = ?2)`,
      )
      .bind(playerId, userId, actor.userId, now),
  ]);
  return changes(linked) >= 1;
}

/** A manager of one of the player's Clubs turns the request down. False when there was none to answer. */
export async function declineLink(db: SqlDatabase, input: { spaceId: string; playerId: string; userId: string; actor: Actor; now: number }): Promise<boolean> {
  const { spaceId, playerId, userId, actor, now } = input;
  const r = await db
    .prepare(
      `UPDATE player_link_requests SET status = 'declined', decided_at = ?6, decided_by = ?5
       WHERE player_id = ?1 AND user_id = ?2 AND status = 'pending' AND ${LINK_DECIDER}`,
    )
    .bind(playerId, userId, spaceId, actor.siteManager ? 1 : 0, actor.userId, now)
    .run();
  return changes(r) >= 1;
}

/**
 * B5.1 (the owner, 2026-12-09: "link to the member's account at once when the email matches a confirmed member of this
 * Club"): a player made just now with an address that is the confirmed one of an account already a member of this
 * Club - and with no player of its own - is linked to it. Only a NEW player with no games: nothing to take over (an
 * existing player's address changed never links anything - A5.3). The account linked, or null.
 */
export async function linkNewPlayerToMember(
  db: SqlDatabase,
  input: { playerId: string; spaceId: string; email: string; phone: string | null; now: number },
): Promise<string | null> {
  // (a phone typed with it that contradicts the account's: not them - as GET /players/me's suggestion has it)
  const member = `SELECT u.id FROM users u JOIN space_members m ON m.user_id = u.id AND m.space_id = ?2
    WHERE u.email = ?3 AND u.email_verified_at IS NOT NULL AND u.disabled_at IS NULL AND (?5 IS NULL OR u.phone IS NULL OR u.phone = ?5)
      AND NOT EXISTS (SELECT 1 FROM players o WHERE o.user_id = u.id)`;
  const row = await db
    .prepare(
      `UPDATE players SET user_id = (${member}), updated_at = ?4
       WHERE id = ?1 AND user_id IS NULL AND merged_into IS NULL AND EXISTS (${member})
         AND NOT EXISTS (SELECT 1 FROM game_players gp WHERE gp.player_id = ?1)
       RETURNING user_id`,
    )
    .bind(input.playerId, input.spaceId, input.email.toLowerCase(), input.now, input.phone)
    .first<{ user_id: string }>();
  return row?.user_id ?? null;
}

/**
 * B5.2: a member given a roster name that wasn't on the roster - a new player made for it - is linked to it when the
 * member has no player of their own yet (a new player: nothing to take over). True when linked.
 */
export async function linkMemberToNewPlayer(db: SqlDatabase, input: { playerId: string; spaceId: string; userId: string; now: number }): Promise<boolean> {
  const r = await db
    .prepare(
      `UPDATE players SET user_id = ?3, updated_at = ?4
       WHERE id = ?1 AND user_id IS NULL AND merged_into IS NULL
         AND NOT EXISTS (SELECT 1 FROM game_players gp WHERE gp.player_id = ?1)
         AND NOT EXISTS (SELECT 1 FROM players o WHERE o.user_id = ?3)
         AND EXISTS (SELECT 1 FROM space_members m WHERE m.space_id = ?2 AND m.user_id = ?3)`,
    )
    .bind(input.playerId, input.spaceId, input.userId, input.now)
    .run();
  return changes(r) >= 1;
}

/**
 * B5.4: an account joining a Club (code, invitation, request) that is already linked to a player on this Club's roster
 * gets its membership linked to that player's name there (the scoreboard link, space_player_links) - unless it has one,
 * or another member has that name. The name linked, or null.
 */
export async function linkMembershipToOwnPlayer(db: SqlDatabase, spaceId: string, userId: string, now: number): Promise<string | null> {
  try {
    const row = await db
      .prepare(
        `INSERT INTO space_player_links (space_id, user_id, player_name, linked_by, created_at)
         SELECT ?1, ?2, cp.name, ?2, ?3 FROM players p
         JOIN club_players cp ON cp.player_id = p.id AND cp.space_id = ?1 AND cp.active = 1 AND cp.declined_at IS NULL AND ${heldPlace('cp')}
         WHERE p.user_id = ?2 AND p.merged_into IS NULL
           AND EXISTS (SELECT 1 FROM space_members m WHERE m.space_id = ?1 AND m.user_id = ?2)
           AND NOT EXISTS (SELECT 1 FROM space_player_links l WHERE l.space_id = ?1 AND (l.user_id = ?2 OR l.player_name = cp.name COLLATE NOCASE))
         RETURNING player_name`,
      )
      .bind(spaceId, userId, now)
      .first<{ player_name: string }>();
    return row?.player_name ?? null;
  } catch (err) {
    // (the name taken by another member a moment ago: no link, as when it was taken before)
    if (err instanceof Error && /UNIQUE constraint failed/i.test(err.message)) return null;
    throw err;
  }
}

// ---- ⏳ roster requests (A6.1) ------------------------------------------------------------------

export interface RosterRequestRow {
  space_id: string;
  space_name: string;
  serial: number | null;
  player_id: string;
  player_name: string | null;
  requested_by_name: string | null;
  pending_since: number;
  as_player: number;
}

/**
 * SQL true when the user ?3 (?4 = 1: a super manager) may answer the request for the player ?2 to join the Club ?1's
 * roster (in an UPDATE of that club_players row): the player herself if she's linked to an account; otherwise the
 * owner of a live Club where she holds a place and whoever asked is neither owner nor manager - never the one who
 * asked - or a super manager.
 */
const ROSTER_DECIDER = `(EXISTS (SELECT 1 FROM players dp WHERE dp.id = ?2 AND dp.user_id = ?3)
  OR (NOT EXISTS (SELECT 1 FROM players dp WHERE dp.id = ?2 AND dp.user_id IS NOT NULL)
      AND (club_players.pending_by IS NULL OR club_players.pending_by <> ?3)
      AND (?4 = 1 OR EXISTS (SELECT 1 FROM club_players o
             JOIN space_members om ON om.space_id = o.space_id AND om.user_id = ?3 AND om.role = 'owner'
             JOIN spaces os ON os.id = o.space_id AND os.deleted_at IS NULL
             WHERE o.player_id = ?2 AND o.space_id <> ?1 AND o.pending_since IS NULL AND o.left_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM space_members rm WHERE rm.space_id = o.space_id AND rm.user_id = club_players.pending_by AND rm.role IN ('owner', 'manager'))))))`;

/**
 * The roster requests waiting for this user's answer: as the player herself ("Raf wants to add you to Le Bar du Coin"),
 * and as the owner of a Club where an unlinked player plays (her name there). Newest first.
 */
export async function rosterRequestsFor(db: SqlDatabase, userId: string): Promise<RosterRequestRow[]> {
  const ownerClub = `SELECT o.%s FROM club_players o
      JOIN space_members om ON om.space_id = o.space_id AND om.user_id = ?1 AND om.role = 'owner'
      JOIN spaces os ON os.id = o.space_id AND os.deleted_at IS NULL
      WHERE o.player_id = cp.player_id AND o.space_id <> cp.space_id AND o.pending_since IS NULL AND o.left_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM space_members rm WHERE rm.space_id = o.space_id AND rm.user_id = cp.pending_by AND rm.role IN ('owner', 'manager'))
      ORDER BY o.added_at LIMIT 1`;
  const { results } = await db
    .prepare(
      `SELECT cp.space_id, s.name AS space_name, s.serial, cp.player_id,
         CASE WHEN p.user_id = ?1 THEN NULL ELSE (${ownerClub.replace('%s', 'name')}) END AS player_name,
         u.name AS requested_by_name, cp.pending_since, (p.user_id IS NOT NULL AND p.user_id = ?1) AS as_player
       FROM club_players cp JOIN players p ON p.id = cp.player_id AND p.merged_into IS NULL
       JOIN spaces s ON s.id = cp.space_id AND s.deleted_at IS NULL
       LEFT JOIN users u ON u.id = cp.pending_by
       WHERE cp.pending_since IS NOT NULL AND cp.declined_at IS NULL
         AND (p.user_id = ?1
              OR (p.user_id IS NULL AND (cp.pending_by IS NULL OR cp.pending_by <> ?1) AND EXISTS (${ownerClub.replace('%s', 'space_id')})))
       ORDER BY cp.pending_since DESC, cp.space_id LIMIT 100`,
    )
    .bind(userId)
    .all<RosterRequestRow>();
  return results;
}

/**
 * The player (or that Club's owner) answers a roster request: accepted, the place is hers - her games there count from
 * now on (recounted; settleRatings next); declined, it goes off the roster for good (kept, out of every list, so the
 * games recorded while it waited never count). Who answered ('player' | 'owner'), or null when it isn't theirs to answer
 * (or was answered already).
 */
export async function answerRosterRequest(
  db: SqlDatabase,
  input: { spaceId: string; playerId: string; actor: Actor; accept: boolean; now: number },
): Promise<'player' | 'owner' | null> {
  const { spaceId, playerId, actor, accept, now } = input;
  const mine = await db.prepare('SELECT 1 AS x FROM players WHERE id = ?1 AND user_id = ?2').bind(playerId, actor.userId).first<{ x: number }>();
  const set = accept ? 'pending_since = NULL, pending_by = NULL, left_at = NULL, updated_at = ?5' : 'active = 0, declined_at = ?5, updated_at = ?5';
  const [answered] = await db.batch([
    db
      .prepare(
        `UPDATE club_players SET ${set}
         WHERE space_id = ?1 AND player_id = ?2 AND pending_since IS NOT NULL AND declined_at IS NULL
           AND EXISTS (SELECT 1 FROM spaces ls WHERE ls.id = ?1 AND ls.deleted_at IS NULL) AND ${ROSTER_DECIDER}`,
      )
      .bind(spaceId, playerId, actor.userId, actor.siteManager ? 1 : 0, now),
    // (her games in that Club: counted now if nothing else holds them back - or, declined, still not)
    ...recountStatements(db, 'g.space_id = ?1 AND g.id IN (SELECT gpx.game_id FROM game_players gpx WHERE gpx.player_id = ?2)', [spaceId, playerId]),
  ]);
  if (changes(answered) < 1) return null;
  return mine ? 'player' : 'owner';
}

/**
 * "Remove me from this roster" (A6.4): the signed-in player takes herself off the roster of a live Club whose member
 * she isn't - active 0, as any removal (her games stay), and left_at, so being put back asks her again. Her player's
 * id, or null when there's no such place.
 */
export async function leaveRoster(db: SqlDatabase, input: { spaceId: string; userId: string; now: number }): Promise<string | null> {
  const row = await db
    .prepare(
      `UPDATE club_players SET active = 0, left_at = ?3, updated_at = ?3
       WHERE space_id = ?1 AND player_id = (SELECT p.id FROM players p WHERE p.user_id = ?2 AND p.merged_into IS NULL)
         AND pending_since IS NULL AND left_at IS NULL AND declined_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM space_members m WHERE m.space_id = ?1 AND m.user_id = ?2)
         AND EXISTS (SELECT 1 FROM spaces s WHERE s.id = ?1 AND s.deleted_at IS NULL)
       RETURNING player_id`,
    )
    .bind(input.spaceId, input.userId, input.now)
    .first<{ player_id: string }>();
  return row?.player_id ?? null;
}

// ---- the Activity lines (src/event-extras.ts ENRICHERS) -----------------------------------------

const MINE = new Set([
  'roster_request_created',
  'roster_request_accepted',
  'roster_request_declined',
  'club_player_left',
  'player_link_requested',
  'player_link_declined',
]);

/**
 * What these events say beyond their row (A5.4, A6.1), read when the trail is shown: the player's name in that event's
 * Club (`playerName`); a contact change's field and masked values from its own record (`field`, `from`, `to`, `state`:
 * 'waiting' (with `expiresAt`) | 'confirmed' | 'replaced' | 'applied'); a roster request's asking Club, in the player's
 * own Clubs' trails (`club: { name, serial }`); a membership linked to its own player (`own`). Merged into what other
 * features set.
 */
export async function identityEvents(db: SqlDatabase, events: EventOut[]): Promise<void> {
  const contact = new Map<EventOut, string>();
  const from = new Map<EventOut, string>();
  const named: EventOut[] = [];
  for (const ev of events) {
    const change = ev.type === 'club_player_updated' ? detailId(ev.detail, 'contact') : null;
    if (change) contact.set(ev, change);
    if (MINE.has(ev.type)) {
      const club = detailId(ev.detail, 'from');
      if (club) from.set(ev, club);
    }
    if ((change || MINE.has(ev.type)) && ev.targetPlayerId) named.push(ev);
    if (ev.type === 'player_linked' && ev.detail === 'own') ev.info = Object.assign(ev.info ?? {}, { own: true });
  }
  if (named.length) {
    const pairs = named.map((ev) => [ev.spaceId ?? '', ev.targetPlayerId]);
    const { results } = await db
      .prepare(
        `SELECT json_extract(j.value, '$[0]') AS space_id, json_extract(j.value, '$[1]') AS player_id,
           COALESCE((SELECT cp.name FROM club_players cp WHERE cp.space_id = json_extract(j.value, '$[0]') AND cp.player_id = json_extract(j.value, '$[1]')),
                    (SELECT p.display_name FROM players p WHERE p.id = json_extract(j.value, '$[1]'))) AS name
         FROM json_each(?1) AS j`,
      )
      .bind(JSON.stringify(pairs))
      .all<{ space_id: string; player_id: string; name: string | null }>();
    const names = new Map(results.map((r) => [`${r.space_id}|${r.player_id}`, r.name]));
    for (const ev of named) ev.info = Object.assign(ev.info ?? {}, { playerName: names.get(`${ev.spaceId ?? ''}|${ev.targetPlayerId}`) ?? null });
  }
  if (contact.size) {
    const { results } = await db
      .prepare(
        `SELECT id, player_id, space_id, kind, old_masked, new_masked, requested_at, expires_at, applied_at, cancelled_at
         FROM player_contact_changes WHERE id IN (SELECT j.value FROM json_each(?1) AS j)`,
      )
      .bind(JSON.stringify([...new Set(contact.values())]))
      .all<ContactChangeRow>();
    const byId = new Map(results.map((r) => [r.id, r]));
    for (const [ev, id] of contact) {
      const r = byId.get(id);
      if (!r) continue;
      const confirmable = r.kind === 'email' && r.new_masked !== null && r.expires_at !== null;
      const state = r.applied_at !== null ? (confirmable ? 'confirmed' : 'applied') : r.cancelled_at !== null ? 'replaced' : 'waiting';
      ev.info = Object.assign(ev.info ?? {}, {
        field: r.kind,
        from: r.old_masked,
        to: r.new_masked,
        state,
        ...(state === 'waiting' ? { expiresAt: r.expires_at } : {}),
      });
    }
  }
  if (from.size) {
    const { results } = await db
      .prepare('SELECT id, name, serial FROM spaces WHERE id IN (SELECT j.value FROM json_each(?1) AS j)')
      .bind(JSON.stringify([...new Set(from.values())]))
      .all<{ id: string; name: string; serial: number | null }>();
    const byId = new Map(results.map((r) => [r.id, r]));
    for (const [ev, id] of from) {
      const s = byId.get(id);
      ev.info = Object.assign(ev.info ?? {}, { club: s ? { name: s.name, serial: formatSerial(s.serial) } : null });
    }
  }
}
