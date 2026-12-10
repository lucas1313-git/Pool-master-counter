// What a Club's Activity says about its 🎱 virtual tables (2026-12-09, migration 0017 - src/club-tables.ts): for
// table_taken_over, table_closed and table_player_freed, the table's number ("Raf took over Table 1", "Sam closed Table
// 2", "Sam freed Ann at Table 1" - the player's name comes from src/activity.ts playerNames) and the pool day it was
// played on - read from club_tables when the trail is shown, never stored in space_events (detail "table:<id>"). One of
// src/event-extras.ts ENRICHERS (a function declaration, and detailId from its own module).
import type { SqlDatabase } from './db.ts';
import { detailId } from './event-detail.ts';
import type { EventOut } from './event-extras.ts';

const TABLE_EVENTS = new Set(['table_taken_over', 'table_closed', 'table_player_freed']);

export async function tableEvents(db: SqlDatabase, events: EventOut[]): Promise<void> {
  const mine = events.filter((e) => TABLE_EVENTS.has(e.type) && detailId(e.detail, 'table') !== null);
  if (!mine.length) return;
  const { results } = await db
    .prepare('SELECT id, space_id, number, day FROM club_tables WHERE id IN (SELECT j.value FROM json_each(?1) AS j)')
    .bind(JSON.stringify([...new Set(mine.map((e) => detailId(e.detail, 'table')!))]))
    .all<{ id: string; space_id: string; number: number; day: string }>();
  const byId = new Map(results.map((r) => [r.id, r]));
  for (const e of mine) {
    const r = byId.get(detailId(e.detail, 'table')!);
    // (an event names a table of its own Club - anything else is left as it is)
    if (!r || (e.spaceId !== null && r.space_id !== e.spaceId)) continue;
    e.info = Object.assign(e.info || {}, { tableNumber: r.number, tableDay: r.day });
  }
}
