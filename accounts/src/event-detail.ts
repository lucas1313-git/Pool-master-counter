// Reading an event's detail (src/space-store.ts SpaceEvent: a short code, e.g. "game:<id>", "name;rename:<id>").
// Its own module so the features that read details (src/activity.ts and the like) and src/event-extras.ts, which
// lists them, don't import each other.

/** The id after `kind:` in an event's detail ("merge:abc" → "abc"), or null. */
export function detailId(detail: string | null, kind: string): string | null {
  if (!detail || !detail.startsWith(kind + ':')) return null;
  const id = detail.slice(kind.length + 1).split(';')[0] ?? '';
  return id === '' ? null : id;
}
