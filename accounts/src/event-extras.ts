// What an Activity line needs beyond its own row (2026-12-09, the signed-in night test: "Raf took back a game", "Raf
// merged two players into one" - never which game, whose, or who was merged into whom). Each feature keeps what it
// knows about its events in its own tables, finds them by the id in the event's detail ("merge:<id>", "game:<id>"),
// and hangs it on the event as `info`, for the page to say in words. Names, scores and reasons are read here, at the
// time the trail is shown to someone allowed to see it - never stored in space_events, whose detail stays a short
// code: never text a user typed, never a contact detail (src/space-store.ts SpaceEvent).
import type { SqlDatabase } from './db.ts';
import { gameEvents } from './game-events.ts';

/** An event as the trail answers it (src/spaces.ts eventJson), with what a feature adds. */
export interface EventOut {
  id: number;
  at: number;
  spaceId: string | null;
  type: string;
  targetPlayerId: string | null;
  detail: string | null;
  info?: Record<string, unknown>;
}

/** Reads what it keeps about some of these events and sets their `info` (leaving the others alone). */
export type EventEnricher = (db: SqlDatabase, events: EventOut[]) => Promise<void>;

/** One per feature - add yours here. */
const ENRICHERS: EventEnricher[] = [gameEvents];

export async function enrichEvents(db: SqlDatabase, events: EventOut[]): Promise<void> {
  if (events.length === 0) return;
  for (const enrich of ENRICHERS) await enrich(db, events);
}

/** The id after `kind:` in an event's detail ("merge:abc" → "abc"), or null. */
export function detailId(detail: string | null, kind: string): string | null {
  if (!detail || !detail.startsWith(kind + ':')) return null;
  const id = detail.slice(kind.length + 1).split(';')[0] ?? '';
  return id === '' ? null : id;
}
