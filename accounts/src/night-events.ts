// What a Club's Activity says about its nights (2026-12-09, the end of the evening - src/nights.ts): a night closed (by
// someone, or by the 5 a.m. boundary: "session:<id>;auto"), opened again (with why), its results emailed; a game's
// winner changed (the corrected copy's players, the one it replaced, why); and "🚩 This is wrong" on a line of a
// player's record (which kind of change). Read from club_sessions, night_changes, games and record_changes when the
// trail is shown - never stored in space_events. One of src/event-extras.ts ENRICHERS (a function declaration, and
// detailId from its own module: event-extras.ts imports this one).
import type { SqlDatabase } from './db.ts';
import { gamesByIds, playersOfGames } from './club-store.ts';
import { detailId } from './event-detail.ts';
import type { EventOut } from './event-extras.ts';

const SESSION_EVENTS = new Set(['session_closed', 'session_reopened', 'night_emailed', 'night_phones_read']);

export async function nightEvents(db: SqlDatabase, events: EventOut[]): Promise<void> {
  const sessionEvents = events.filter((e) => SESSION_EVENTS.has(e.type) && detailId(e.detail, 'session') !== null);
  if (sessionEvents.length) {
    const ids = [...new Set(sessionEvents.map((e) => detailId(e.detail, 'session')!))];
    const { results } = await db
      .prepare('SELECT id, space_id, kind, day, ended_at FROM club_sessions WHERE id IN (SELECT j.value FROM json_each(?1) AS j)')
      .bind(JSON.stringify(ids))
      .all<{ id: string; space_id: string; kind: string; day: string | null; ended_at: number | null }>();
    const byId = new Map(results.map((r) => [r.id, r]));
    const { results: reopened } = await db
      .prepare("SELECT session_id, reason, created_at FROM night_changes WHERE kind = 'reopened' AND session_id IN (SELECT j.value FROM json_each(?1) AS j)")
      .bind(JSON.stringify(ids))
      .all<{ session_id: string; reason: string | null; created_at: number }>();
    for (const e of sessionEvents) {
      const s = byId.get(detailId(e.detail, 'session')!);
      // (an event names a session of its own Club - anything else is left as it is)
      if (!s || (e.spaceId !== null && s.space_id !== e.spaceId)) continue;
      const info: Record<string, unknown> = { sessionId: s.id, kind: s.kind, day: s.day };
      if (e.type === 'session_closed') info.auto = (e.detail ?? '').endsWith(';auto');
      if (e.type === 'session_reopened') {
        const why = reopened.filter((r) => r.session_id === s.id && r.created_at <= e.at).sort((a, b) => b.created_at - a.created_at)[0];
        info.reason = why?.reason ?? null;
      }
      e.info = Object.assign(e.info || {}, info);
    }
  }
  const winnerEvents = events.filter((e) => e.type === 'game_winner_changed' && detailId(e.detail, 'game') !== null);
  if (winnerEvents.length) {
    const copies = await gamesByIds(db, [...new Set(winnerEvents.map((e) => detailId(e.detail, 'game')!))]);
    const olds = await gamesByIds(db, copies.map((g) => g.corrected_from).filter((x): x is string => !!x));
    const players = await playersOfGames(db, [...copies.map((g) => g.id), ...olds.map((g) => g.id)]);
    const copyById = new Map(copies.map((g) => [g.id, g]));
    const oldById = new Map(olds.map((g) => [g.id, g]));
    const side = (id: string) => (players.get(id) ?? []).map((p) => ({ name: p.name, won: p.won === 1, score: p.score }));
    for (const e of winnerEvents) {
      const g = copyById.get(detailId(e.detail, 'game')!);
      if (!g || (e.spaceId !== null && g.space_id !== e.spaceId)) continue;
      const old = g.corrected_from ? oldById.get(g.corrected_from) : undefined;
      e.info = Object.assign(e.info || {}, {
        gameId: g.id,
        players: side(g.id),
        playedAt: g.played_at,
        replaced: g.corrected_from,
        before: old ? side(old.id) : [],
        reason: old ? old.void_reason : null,
        role: old ? old.void_role : null,
      });
    }
  }
  const disputes = events.filter((e) => e.type === 'record_disputed' && detailId(e.detail, 'change') !== null);
  if (disputes.length) {
    const ids = [...new Set(disputes.map((e) => Number(detailId(e.detail, 'change'))).filter((n) => Number.isSafeInteger(n)))];
    const { results } = await db
      .prepare('SELECT id, space_id, kind, game_id FROM record_changes WHERE id IN (SELECT j.value FROM json_each(?1) AS j)')
      .bind(JSON.stringify(ids))
      .all<{ id: number; space_id: string; kind: string; game_id: string | null }>();
    const byId = new Map(results.map((r) => [r.id, r]));
    for (const e of disputes) {
      const r = byId.get(Number(detailId(e.detail, 'change')));
      if (!r || (e.spaceId !== null && r.space_id !== e.spaceId)) continue;
      e.info = Object.assign(e.info || {}, { changeId: r.id, changeKind: r.kind, gameId: r.game_id });
    }
  }
}
