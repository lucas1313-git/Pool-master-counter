// An event's detail read back (src/event-extras.ts): kept apart so a feature's enricher can import it without importing
// event-extras.ts, which imports the enrichers (no import cycle).

/** The id after `kind:` in an event's detail ("merge:abc" → "abc"), or null. */
export function detailId(detail: string | null, kind: string): string | null {
  if (!detail || !detail.startsWith(kind + ':')) return null;
  const id = detail.slice(kind.length + 1).split(';')[0] ?? '';
  return id === '' ? null : id;
}
