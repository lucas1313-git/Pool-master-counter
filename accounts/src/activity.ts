// Activity that can be used to hunt (2026-12-09, the signed-in night test: "Raf took back a game", "Raf renamed a
// player", "Sam took a player off the roster" x 7 - what happened, never to whom; finding A7) and renames that leave a
// trace (finding A13: Denis, a 2-14 record, renamed onto "Sam", the name a merge had just freed).
//   - the kinds a trail can be filtered by (GET /spaces/:id/events?kind=&actor=&player=, /admin/events too);
//   - what this module hangs on events at read time (src/event-extras.ts): the player's name in that Club, an
//     invitation's masked address and role, a rename's old and new names;
//   - renames: kept (migration 0013), refused onto a name that's taken in another way, shown as "(was Denis)" for 7
//     days.
import { newId } from './crypto.ts';
import type { SqlDatabase, SqlStatement } from './db.ts';
import { detailId } from './event-detail.ts';
import type { EventOut } from './event-extras.ts';
import { nameKey } from './club-validate.ts';

// ---- filtering a trail ------------------------------------------------------------------------

/** What the page offers to filter by - each kind a fixed piece of SQL over `e` (nothing typed goes into it). */
export const ACTIVITY_KINDS = {
  // (🌙 a night closed, opened again, its results emailed - 2026-12-09, src/nights.ts)
  recorded: `e.type IN ('game_recorded', 'session_closed', 'session_reopened', 'night_emailed')`,
  // (held_games_counted / held_games_taken_back: ⏳ the games that waited for the owner, decided - src/clubs.ts; ✏️ a
  // winner changed, 🚩 a player's "This is wrong" - 2026-12-09)
  voids: `(e.type IN ('game_voided', 'game_restored', 'game_winner_changed', 'record_disputed') OR e.type LIKE 'game\\_void%' ESCAPE '\\' OR e.type LIKE 'games\\_%' ESCAPE '\\'
     OR e.type LIKE 'held\\_games\\_%' ESCAPE '\\')`,
  merges: `e.type IN ('players_merged', 'players_unmerged')`,
  renames: `(e.type = 'club_player_updated' AND (e.detail = 'name' OR e.detail LIKE 'name;%'))`,
  // (📱 night_phones_read: the night's recipients' phones read to text its report - 2026-12-21)
  contacts: `((e.type = 'club_player_updated' AND (e.detail = 'contact' OR e.detail LIKE 'contact;%' OR e.detail LIKE 'contact:%')) OR e.type LIKE 'player\\_contact%' ESCAPE '\\'
     OR e.type LIKE 'player\\_account%' ESCAPE '\\' OR e.type LIKE 'player\\_link%' ESCAPE '\\' OR e.type = 'night_phones_read')`,
  // (name_lookalike_refused: 🔤 a look-alike or mixed-alphabet name refused - src/name-lookalikes.ts)
  roster: `(e.type IN ('club_player_added', 'club_player_left', 'name_lookalike_refused') OR e.type LIKE 'club\\_player\\_pending%' ESCAPE '\\' OR e.type LIKE 'roster\\_%' ESCAPE '\\'
     OR (e.type = 'club_player_updated' AND (e.detail IN ('active', 'inactive') OR e.detail LIKE 'active;%' OR e.detail LIKE 'inactive;%'))
     OR e.type IN ('players_graveyarded', 'players_restored'))`,
  imports: `(e.type LIKE 'import\\_%' ESCAPE '\\' OR (e.type = 'club_player_added' AND e.detail = 'import'))`,
  members: `(e.type LIKE 'member\\_%' ESCAPE '\\' OR e.type LIKE 'invite\\_%' ESCAPE '\\' OR e.type LIKE 'request\\_%' ESCAPE '\\'
     OR e.type IN ('player_linked', 'player_unlinked'))`,
  club: `(e.type LIKE 'space\\_%' ESCAPE '\\' OR e.type LIKE 'handover\\_%' ESCAPE '\\' OR e.type = 'owner_transferred')`,
  // (🎱 virtual tables, 2026-12-09 - a table taken over, closed by a manager, a player freed: src/club-tables.ts)
  tables: `e.type LIKE 'table\\_%' ESCAPE '\\'`,
} as const;
export type ActivityKind = keyof typeof ACTIVITY_KINDS;

export interface EventFilter {
  kinds: ActivityKind[];
  actorUserId: string | null;
  targetPlayerId: string | null;
}

export const NO_FILTER: EventFilter = { kinds: [], actorUserId: null, targetPlayerId: null };

/** The kinds named in `kind=a,b` that exist (unknown ones are refused by the caller), or null when one isn't known. */
export function readKinds(raw: string | undefined): ActivityKind[] | null {
  if (raw === undefined || raw === '') return [];
  const out: ActivityKind[] = [];
  for (const k of raw.split(',')) {
    if (!Object.prototype.hasOwnProperty.call(ACTIVITY_KINDS, k)) return null;
    if (!out.includes(k as ActivityKind)) out.push(k as ActivityKind);
  }
  return out;
}

/** The filter as SQL over `e`, its values bound from parameter number `first` on. */
export function filterSql(filter: EventFilter, first: number): { sql: string; values: string[] } {
  const parts: string[] = [];
  const values: string[] = [];
  if (filter.kinds.length) parts.push('(' + filter.kinds.map((k) => ACTIVITY_KINDS[k]).join(' OR ') + ')');
  if (filter.actorUserId !== null) {
    parts.push(`e.actor_user_id = ?${first + values.length}`);
    values.push(filter.actorUserId);
  }
  if (filter.targetPlayerId !== null) {
    parts.push(`e.target_player_id = ?${first + values.length}`);
    values.push(filter.targetPlayerId);
  }
  return { sql: parts.length ? ' AND ' + parts.join(' AND ') : '', values };
}

// ---- what a line says about its target --------------------------------------------------------

/** The player an event is about, by their name in that Club (any line with a target player). */
async function playerNames(db: SqlDatabase, events: EventOut[]): Promise<void> {
  const wanted = events.filter((e) => e.targetPlayerId !== null);
  if (!wanted.length) return;
  const pairs = [...new Set(wanted.map((e) => JSON.stringify([e.spaceId ?? '', e.targetPlayerId])))].map((p) => JSON.parse(p) as [string, string]);
  const { results } = await db
    .prepare(
      `SELECT json_extract(j.value, '$[0]') AS space_id, p.id AS player_id,
         COALESCE((SELECT cp.name FROM club_players cp WHERE cp.space_id = json_extract(j.value, '$[0]') AND cp.player_id = p.id), p.display_name) AS name
       FROM json_each(?1) AS j JOIN players p ON p.id = json_extract(j.value, '$[1]')`,
    )
    .bind(JSON.stringify(pairs))
    .all<{ space_id: string; player_id: string; name: string }>();
  const byPair = new Map(results.map((r) => [r.space_id + ' ' + r.player_id, r.name]));
  for (const e of wanted) {
    const name = byPair.get((e.spaceId ?? '') + ' ' + e.targetPlayerId);
    if (name !== undefined) e.info = Object.assign(e.info ?? {}, { playerName: name });
  }
}

/** An invitation by email: its role and the address as the invitations list shows it (k***@example.com). */
async function invites(db: SqlDatabase, events: EventOut[]): Promise<void> {
  const wanted = events.filter((e) => e.type === 'invite_created' && detailId(subDetail(e.detail), 'invite'));
  if (!wanted.length) return;
  const ids = wanted.map((e) => detailId(subDetail(e.detail), 'invite')!);
  const { results } = await db
    .prepare('SELECT id, email_hint, role FROM space_invites WHERE id IN (SELECT j.value FROM json_each(?1) AS j)')
    .bind(JSON.stringify(ids))
    .all<{ id: string; email_hint: string; role: string }>();
  const byId = new Map(results.map((r) => [r.id, r]));
  for (const e of wanted) {
    const r = byId.get(detailId(subDetail(e.detail), 'invite')!);
    if (r) e.info = Object.assign(e.info ?? {}, { emailHint: r.email_hint, role: r.role });
  }
}

/** A rename: the name before and after ("renamed Denis → Sam"). */
async function renames(db: SqlDatabase, events: EventOut[]): Promise<void> {
  const wanted = events.filter((e) => e.type === 'club_player_updated' && detailId(subDetail(e.detail), 'rename'));
  if (!wanted.length) return;
  const { results } = await db
    .prepare('SELECT id, old_name, new_name FROM club_player_renames WHERE id IN (SELECT j.value FROM json_each(?1) AS j)')
    .bind(JSON.stringify(wanted.map((e) => detailId(subDetail(e.detail), 'rename')!)))
    .all<{ id: string; old_name: string; new_name: string }>();
  const byId = new Map(results.map((r) => [r.id, r]));
  for (const e of wanted) {
    const r = byId.get(detailId(subDetail(e.detail), 'rename')!);
    if (r) e.info = Object.assign(e.info ?? {}, { oldName: r.old_name, newName: r.new_name });
  }
}

/** "name;rename:<id>" → "rename:<id>" (a detail's kind first, then what points at the feature's own row). */
function subDetail(detail: string | null): string | null {
  if (!detail) return null;
  const i = detail.indexOf(';');
  return i < 0 ? detail : detail.slice(i + 1);
}

export const ACTIVITY_ENRICHERS = [playerNames, invites, renames];

// ---- members: games each one recorded ----------------------------------------------------------

/** How many live games each member recorded in this Club (taken back or not) - /manage › Members. */
export async function gamesRecordedBy(db: SqlDatabase, spaceId: string): Promise<Map<string, number>> {
  const { results } = await db
    .prepare(`SELECT recorded_by, COUNT(*) AS n FROM games WHERE space_id = ?1 AND source = 'live' AND recorded_by IS NOT NULL GROUP BY recorded_by`)
    .bind(spaceId)
    .all<{ recorded_by: string; n: number }>();
  return new Map(results.map((r) => [r.recorded_by, r.n]));
}

// ---- renames -----------------------------------------------------------------------------------

export const RENAME_SHOWN_MS = 7 * 24 * 60 * 60 * 1000;
export const NAME_RESERVED_MS = 30 * 24 * 60 * 60 * 1000;

/** The rename kept, with its id (for the event's detail "name;rename:<id>"). */
export function renameStatement(
  db: SqlDatabase,
  input: { spaceId: string; playerId: string; oldName: string; newName: string; by: string; now: number },
): { id: string; statement: SqlStatement } {
  const id = newId();
  return {
    id,
    statement: db
      .prepare('INSERT INTO club_player_renames (id, space_id, player_id, old_name, new_name, renamed_by, renamed_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(id, input.spaceId, input.playerId, input.oldName, input.newName, input.by, input.now),
  };
}

/** Whether this player has played in this Club (a rename is then the owner's: the new name lands on every game). */
export async function hasGamesHere(db: SqlDatabase, spaceId: string, playerId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS x FROM game_players gp JOIN games g ON g.id = gp.game_id WHERE gp.player_id = ?1 AND g.space_id = ?2 LIMIT 1')
    .bind(playerId, spaceId)
    .first<{ x: number }>();
  return row !== null;
}

/**
 * Why `name` can't be this player's new name in this Club (null when it can): a member's scoreboard link, or the
 * name of another player taken off this roster - or merged away from it - in the last 30 days. (The active roster's
 * own names are the unique index's to refuse.)
 */
export async function nameReserved(
  db: SqlDatabase,
  input: { spaceId: string; playerId: string; name: string; now: number },
): Promise<'member_link' | 'recently_removed' | 'recently_merged' | null> {
  const key = nameKey(input.name);
  const since = input.now - NAME_RESERVED_MS;
  const link = await db
    .prepare(
      `SELECT 1 AS x FROM space_player_links l WHERE l.space_id = ?1 AND l.player_name = ?2 COLLATE NOCASE
         AND NOT EXISTS (SELECT 1 FROM club_players cp WHERE cp.space_id = ?1 AND cp.player_id = ?3 AND cp.name = l.player_name COLLATE NOCASE) LIMIT 1`,
    )
    .bind(input.spaceId, input.name, input.playerId)
    .first<{ x: number }>();
  if (link) return 'member_link';
  const removed = await db
    .prepare('SELECT 1 AS x FROM club_players WHERE space_id = ?1 AND name_key = ?2 AND active = 0 AND player_id <> ?3 AND updated_at >= ?4 LIMIT 1')
    .bind(input.spaceId, key, input.playerId, since)
    .first<{ x: number }>();
  if (removed) return 'recently_removed';
  // (a player merged away from this Club: their name here kept as an alias - src/player-merges.ts, migration 0010 -
  // while the merge stands; renaming the kept player themselves to it is fine - they're that person now)
  const merged = await db
    .prepare(
      `SELECT 1 AS x FROM player_aliases pa JOIN players p ON p.id = pa.player_id
       WHERE pa.space_id = ?1 AND pa.name_key = ?2 AND pa.merged_at >= ?3 AND p.merged_into IS NOT NULL AND p.merged_into <> ?4
       LIMIT 1`,
    )
    .bind(input.spaceId, key, since, input.playerId)
    .first<{ x: number }>();
  return merged ? 'recently_merged' : null;
}

/** The names these players had before a rename in this Club in the last 7 days ("(was Denis)"): the first old name. */
export async function wasNames(db: SqlDatabase, spaceId: string, playerIds: string[], now: number): Promise<Map<string, string>> {
  if (!playerIds.length) return new Map();
  const { results } = await db
    .prepare(
      `SELECT player_id, old_name FROM club_player_renames
       WHERE space_id = ?1 AND renamed_at >= ?2 AND player_id IN (SELECT j.value FROM json_each(?3) AS j)
       ORDER BY renamed_at DESC`,
    )
    .bind(spaceId, now - RENAME_SHOWN_MS, JSON.stringify(playerIds))
    .all<{ player_id: string; old_name: string }>();
  // (renamed twice this week: the name the Club knew them by before - the oldest of the week)
  const out = new Map<string, string>();
  for (const r of results) out.set(r.player_id, r.old_name);
  return out;
}

/** Renames kept past what anything shows (the trail keeps its events for as long as space_events do). */
export function purgeRenamesStatement(db: SqlDatabase, now: number, keepMs: number): SqlStatement {
  return db.prepare('DELETE FROM club_player_renames WHERE renamed_at < ?1').bind(now - keepMs);
}
