// Who was merged into whom, in a Club's Activity (2026-12-09, the signed-in night test: "Raf merged two players into
// one" - never which two; the owner: "Write players_merged into the Activity of EVERY Club either player is on, with
// both names and both game counts ('Raf merged Sam (2 games) into Raf')"). Registered in src/event-extras.ts ENRICHERS
// (and imported by nothing else: a function declaration, and detailId from its own module, so the two files' import
// cycle can't reach a binding before it's set). The journal it reads: player_merges, migration 0010 - 30 days.
import type { SqlDatabase } from './db.ts';
import { detailId } from './event-detail.ts';
import type { EventOut } from './event-extras.ts';
import type { MergeRow } from './club-store.ts';

/** A player's name on one Club's roster as the journal kept it (JSON rows: { space, name, ... }), or null. */
function rosterName(rows: string, spaceId: string | null): string | null {
  if (spaceId === null) return null;
  try {
    const list = JSON.parse(rows) as Array<{ space?: unknown; name?: unknown }>;
    const row = Array.isArray(list) ? list.find((r) => r && r.space === spaceId) : undefined;
    return row && typeof row.name === 'string' ? row.name : null;
  } catch {
    return null;
  }
}

/**
 * players_merged / players_unmerged ("merge:<id>"): info { mergeId, fromName, intoName, fromGames, intoGames, undoneAt }
 * - each name the player's on that event's Club roster when merged if they were on it, else their display name; the
 * counted games each had then; when it was undone, if it was. Nothing once the journal is gone: the plain line.
 */
export async function mergeEvents(db: SqlDatabase, events: EventOut[]): Promise<void> {
  const mine = events.filter((e) => e.type === 'players_merged' || e.type === 'players_unmerged');
  const ids = [...new Set(mine.map((e) => detailId(e.detail, 'merge')).filter((x): x is string => x !== null))];
  if (ids.length === 0) return;
  const { results } = await db
    .prepare(
      `SELECT id, from_name, into_name, from_games, into_games, from_rosters, into_rosters, undone_at
       FROM player_merges WHERE id IN (SELECT j.value FROM json_each(?1) AS j)`,
    )
    .bind(JSON.stringify(ids))
    .all<Pick<MergeRow, 'id' | 'from_name' | 'into_name' | 'from_games' | 'into_games' | 'from_rosters' | 'into_rosters' | 'undone_at'>>();
  const byId = new Map(results.map((r) => [r.id, r]));
  for (const e of mine) {
    const m = byId.get(detailId(e.detail, 'merge') ?? '');
    if (!m) continue;
    // (merged into what the trail already knows of the event - another feature's info stays)
    e.info = Object.assign(e.info ?? {}, {
      mergeId: m.id,
      fromName: rosterName(m.from_rosters, e.spaceId) ?? m.from_name,
      intoName: rosterName(m.into_rosters, e.spaceId) ?? m.into_name,
      fromGames: m.from_games,
      intoGames: m.into_games,
      undoneAt: m.undone_at,
    });
  }
}
