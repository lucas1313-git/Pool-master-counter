// An event's detail is a short code ("game:<id>", "merge:<id>", "import:<id>" - src/space-store.ts SpaceEvent): the id
// after its kind, for what a feature keeps about its own events (src/event-extras.ts). Its own module, so an enricher
// can read it without importing event-extras.ts, which imports every enricher.

/** The id after `kind:` in an event's detail ("merge:abc" → "abc"), or null. */
export function detailId(detail: string | null, kind: string): string | null {
  if (!detail || !detail.startsWith(kind + ':')) return null;
  const id = detail.slice(kind.length + 1).split(';')[0] ?? '';
  return id === '' ? null : id;
}
