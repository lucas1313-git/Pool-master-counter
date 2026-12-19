// What a Club's Activity says about its games (2026-12-09, the signed-in night test: "Raf took back a game" - never
// which, whose or why; nobody could see who sent a week of games at 3:33 AM): for game_recorded, game_voided,
// game_restored and the take-back requests, the game's players (their names in the Club, who won, the scores), its date,
// who recorded it and when it reached the server, a take-back's reason and role - read from the games rows,
// record_changes and game_void_requests (migration 0011) when the trail is shown, never stored in space_events. One of
// src/event-extras.ts ENRICHERS (a function declaration, and detailId from its own module: event-extras.ts imports
// this one).
import type { SqlDatabase } from './db.ts';
import { gameChanges, gamesByIds, playersOfGames, userNames, voidRequestsOf, type VoidRequestRow } from './club-store.ts';
import { detailId } from './event-detail.ts';
import type { EventOut } from './event-extras.ts';

const GAME_EVENTS = new Set(['game_recorded', 'game_voided', 'game_restored', 'game_void_requested', 'game_void_approved', 'game_void_declined']);

/** The latest of `rows` at or before `at` (by `time`), or null. */
function latest<T>(rows: T[], time: (r: T) => number | null, at: number): T | null {
  let best: T | null = null;
  for (const r of rows) {
    const t = time(r);
    if (t !== null && t <= at && (best === null || t >= (time(best) ?? 0))) best = r;
  }
  return best;
}

export async function gameEvents(db: SqlDatabase, events: EventOut[]): Promise<void> {
  const mine = events.filter((e) => GAME_EVENTS.has(e.type) && detailId(e.detail, 'game') !== null);
  if (!mine.length) return;
  const games = new Map((await gamesByIds(db, [...new Set(mine.map((e) => detailId(e.detail, 'game')!))])).map((g) => [g.id, g]));
  const ids = [...games.keys()];
  const players = await playersOfGames(db, ids);
  const changes = await gameChanges(db, ids);
  const requests = await voidRequestsOf(db, ids);
  const names = await userNames(db, [...[...games.values()].map((g) => g.recorded_by), ...requests.map((r) => r.requested_by)]);
  const person = (id: string | null) => (id ? { userId: id, name: names.get(id) ?? '' } : null);
  const requestInfo = (r: VoidRequestRow | null) =>
    r ? { reason: r.reason, needs: r.needs, requesterRole: r.requester_role, requester: person(r.requested_by), requestedAt: r.created_at } : {};
  for (const e of mine) {
    const id = detailId(e.detail, 'game')!;
    const g = games.get(id);
    // (an event names a game of its own Club - anything else is left as it is)
    if (!g || (e.spaceId !== null && g.space_id !== e.spaceId)) continue;
    const info: Record<string, unknown> = {
      gameId: id,
      players: (players.get(id) ?? []).map((p) => ({ name: p.name, won: p.won === 1, score: p.score })),
      playedAt: g.played_at,
    };
    const ofGame = (kind: string) => changes.filter((x) => x.game_id === id && x.kind === kind);
    const asked = requests.filter((r) => r.game_id === id);
    switch (e.type) {
      case 'game_recorded':
        // (held: ⏳ while it still waits for the owner - null once counted or never held)
        Object.assign(info, { recordedAt: g.recorded_at, recorder: person(g.recorded_by), recorderUserId: g.recorded_by, held: g.voided_at === null ? g.held : null });
        break;
      case 'game_voided': {
        const ch = latest(ofGame('voided'), (x) => x.created_at, e.at);
        Object.assign(info, ch ? { role: ch.role, reason: ch.reason } : { role: g.void_role, reason: g.void_reason });
        break;
      }
      case 'game_restored': {
        const ch = latest(ofGame('restored'), (x) => x.created_at, e.at);
        Object.assign(info, { role: ch?.role ?? null });
        break;
      }
      case 'game_void_requested':
        Object.assign(info, requestInfo(latest(asked, (r) => r.created_at, e.at)));
        break;
      case 'game_void_approved':
        Object.assign(info, requestInfo(latest(asked.filter((r) => r.status === 'approved'), (r) => r.decided_at, e.at)));
        break;
      case 'game_void_declined':
        Object.assign(info, requestInfo(latest(asked.filter((r) => r.status === 'declined'), (r) => r.decided_at, e.at)));
        break;
    }
    // (merged into what other enrichers set - the player's name of an event about one, for instance)
    e.info = Object.assign(e.info || {}, info);
  }
}
