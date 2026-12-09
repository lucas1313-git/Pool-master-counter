// An event's detail read back (space_events.detail: a short code - "merge:<id>", "game:<id>" - src/space-store.ts
// SpaceEvent). Its own module so the Activity enrichers (src/event-extras.ts ENRICHERS) import it without an import
// cycle through event-extras.ts.

/** The id after `kind:` in an event's detail ("merge:abc" → "abc"), or null. */
export function detailId(detail: string | null, kind: string): string | null {
  if (!detail || !detail.startsWith(kind + ':')) return null;
  const id = detail.slice(kind.length + 1).split(';')[0] ?? '';
  return id === '' ? null : id;
}
