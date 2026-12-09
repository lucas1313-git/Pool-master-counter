// What a merge leaves behind, read back (2026-12-09, the signed-in night test: "Raf merged two players into one" - never
// who into whom, and nothing to put it back; the owner: "Write players_merged into the Activity of EVERY Club either
// player is on, with both names and both game counts ... Show 'merged from <name> by <who>' on the kept player for 30
// days", and "one merge must hold everywhere" - the scoreboards told the old names). The writes - the merge with its
// journal, the un-merge - are src/club-store.ts mergePlayers / undoMerge; the tables, migration 0010:
//   * player_merges, the journal (30 days): the kept player's "merged from ..." on a roster (mergedIntoRoster), the
//     Clubs an event goes to (liveClubsOf) - an Activity line's names and game counts: src/merge-events.ts;
//   * player_aliases (as long as the Club): the old roster names for the scoreboards (aliasesOf, mergedName).
// Names here are roster names (or a player's display name), read when the trail or the roster is shown to someone
// allowed to see it - never stored in space_events.
import type { SqlDatabase, SqlStatement } from './db.ts';
import { MAX_ROSTER_PER_CLUB, MERGE_UNDO_MS, type MergeRow } from './club-store.ts';
import { nameKey } from './club-validate.ts';

/** The live Clubs among a merge's (its journal's `clubs`): where its Activity lines go. */
export async function liveClubsOf(db: SqlDatabase, merge: Pick<MergeRow, 'clubs'>): Promise<string[]> {
  const { results } = await db
    .prepare('SELECT s.id FROM spaces s WHERE s.id IN (SELECT j.value FROM json_each(?1) AS j) AND s.deleted_at IS NULL ORDER BY s.created_at, s.id')
    .bind(merge.clubs)
    .all<{ id: string }>();
  return results.map((r) => r.id);
}

export interface MergedFromRow {
  id: string;
  into_player_id: string;
  name: string;
  merged_at: number;
  by_name: string | null;
  by_email: string | null;
}

/**
 * The merges into this Club's roster players in the last 30 days, not undone, newest first, by kept player: the old
 * player's name on this roster if they were on it (else their display name), who merged them and when.
 */
export async function mergedIntoRoster(db: SqlDatabase, spaceId: string, now: number): Promise<Map<string, MergedFromRow[]>> {
  const { results } = await db
    .prepare(
      `SELECT pm.id, pm.into_player_id,
         COALESCE((SELECT json_extract(r.value, '$.name') FROM json_each(pm.from_rosters) AS r WHERE json_extract(r.value, '$.space') = ?1), pm.from_name) AS name,
         pm.merged_at, u.name AS by_name, u.email AS by_email
       FROM player_merges pm LEFT JOIN users u ON u.id = pm.merged_by
       WHERE pm.into_player_id IN (SELECT cp.player_id FROM club_players cp WHERE cp.space_id = ?1)
         AND pm.undone_at IS NULL AND pm.merged_at > ?2
       ORDER BY pm.merged_at DESC, pm.id LIMIT 500`,
    )
    .bind(spaceId, now - MERGE_UNDO_MS)
    .all<MergedFromRow>();
  const out = new Map<string, MergedFromRow[]>();
  for (const r of results) out.set(r.into_player_id, [...(out.get(r.into_player_id) ?? []), r]);
  return out;
}

export interface AliasRow {
  name: string;
  player_id: string;
  into_player_id: string;
  into_name: string | null;
  merged_at: number;
}

/**
 * Every name merged away on this Club's roster (not undone; no time limit - a scoreboard can come back months later):
 * the old player, and who they are now - the end of the merged_into chain - with that player's name here.
 */
export async function aliasesOf(db: SqlDatabase, spaceId: string, onlyKey: string | null = null): Promise<AliasRow[]> {
  const { results } = await db
    .prepare(
      `WITH RECURSIVE chain (player_id, cur, hops) AS (
         SELECT a.player_id, p.merged_into, 1 FROM player_aliases a JOIN players p ON p.id = a.player_id WHERE a.space_id = ?1 AND (?2 IS NULL OR a.name_key = ?2)
         UNION ALL
         SELECT c.player_id, p.merged_into, c.hops + 1 FROM chain c JOIN players p ON p.id = c.cur WHERE p.merged_into IS NOT NULL AND c.hops < 20
       ),
       ends AS (SELECT c.player_id, c.cur AS into_player_id FROM chain c WHERE c.hops = (SELECT MAX(x.hops) FROM chain x WHERE x.player_id = c.player_id))
       SELECT a.name, a.player_id, e.into_player_id,
         (SELECT cp.name FROM club_players cp WHERE cp.space_id = ?1 AND cp.player_id = e.into_player_id) AS into_name, a.merged_at
       FROM player_aliases a JOIN ends e ON e.player_id = a.player_id
       WHERE a.space_id = ?1 AND (?2 IS NULL OR a.name_key = ?2) AND e.into_player_id IS NOT NULL
       ORDER BY a.name_key, a.player_id LIMIT 2000`,
    )
    .bind(spaceId, onlyKey)
    .all<AliasRow>();
  return results;
}

/** The kept player a name merged away on this roster now is (its alias, the chain followed), with their name here - or null. */
export async function mergedName(db: SqlDatabase, spaceId: string, name: string): Promise<{ playerId: string; name: string } | null> {
  const hit = (await aliasesOf(db, spaceId, nameKey(name))).find((a) => a.into_name !== null);
  return hit && hit.into_name !== null ? { playerId: hit.into_player_id, name: hit.into_name } : null;
}

/** Players taken off this Club's roster (active = 0): their name here, and since when. */
export async function removedOf(db: SqlDatabase, spaceId: string): Promise<Array<{ name: string; player_id: string; updated_at: number }>> {
  const { results } = await db
    .prepare('SELECT cp.name, cp.player_id, cp.updated_at FROM club_players cp WHERE cp.space_id = ?1 AND cp.active = 0 ORDER BY cp.name_key, cp.player_id LIMIT ?2')
    .bind(spaceId, MAX_ROSTER_PER_CLUB + 50)
    .all<{ name: string; player_id: string; updated_at: number }>();
  return results;
}

/** Daily: journals past their 30 days go (their un-merge with them; the aliases stay). */
export function mergeJournalCleanupStatements(db: SqlDatabase, now: number): SqlStatement[] {
  return [db.prepare('DELETE FROM player_merges WHERE merged_at <= ?1').bind(now - MERGE_UNDO_MS)];
}
