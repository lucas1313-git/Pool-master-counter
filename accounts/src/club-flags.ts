// 🚩 The flags on a Club, for super managers (2026-12-09, the signed-in night test: the flags "cried wolf on honest
// nights and missed real cheating" - the owner's A11: drop 'isolated' while there are fewer than 3 live Clubs, base
// 'burst' on games per table-hour, add flags that point at a person, link each flag to the Activity filtered to it,
// "✓ Looked at it" hiding a flag until new evidence arrives; and A10: "email every super manager once a day when a 🚩
// flag is new").
//
// A flag is worked out when asked: the Club's own (src/club-store.ts clubFlags - no_contacts, burst, one_winner,
// isolated, new_busy) and the ones that point at a person, from what's already kept (games, imports, the Activity):
//   backup_merged      a backup's games merged into the Club in the last 30 days - who uploaded it;
//   voids_of_others    3 or more games taken back in 30 days by someone who didn't record them - who took them back;
//   identity_changes   players merged, contact details changed in the Club in 30 days - who did it;
//   starter_new_names  a 🎱 game starter who put more than 5 new names on the roster in one night - who;
//   backdated          games dated before the Club existed (a backup of its creator's or owner's aside) - who recorded them;
//   held_games         ⏳ games waiting for the owner (late, past 60 an hour, a backup) - who sent them;
//   player_disputes    "🚩 This is wrong" said of a line of "Changes to my record" in 30 days - who said it (2026-12-09,
//                      the end of the evening: src/record-changes.ts);
//   lookalike_names    🔤 player names refused in 30 days for looking like another's ("Zое" next to "Zoe") or mixing
//                      alphabets in a word - who tried (src/name-lookalikes.ts).
// Each comes with its details (`flagDetails[code]`: count, people [{ userId, name, count }], the Activity group that
// shows it, and its own numbers) and its evidence: a number that grows only when something new is behind it (the
// newest event or game behind it, or a count). "✓ Looked at it" keeps the evidence then (club_flag_state, migration
// 0015): the flag stays out of `flags` - in `reviewedFlags` - while its evidence is no more than that.
//
// A code another part of the server adds works here as it is: one in clubFlags is up with evidence 1 until it has
// details; one with details (a query returning PersonFlag rows, added to the list in rawFlags) has as evidence its
// details' `evidence`, else their `count` - and the pages say any code they don't know by its code.
//
// People are named by their account's name, else the part of their address before the @ - to super managers only
// (never into space_events or an email). The daily email names Clubs by their number and flags in our own words.
import type { Config } from './config.ts';
import type { SqlDatabase } from './db.ts';
import { clubFlagsEmail, type EmailSender } from './email.ts';
import { BURST_PER_TABLE_HOUR, clubFlags, clubSignals, formatSerial, type ClubSignalsRow } from './club-store.ts';
import { listSuperManagers, superManagerActive } from './super-managers.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** How far back the flags that point at a person look. */
export const FLAG_WINDOW_MS = 30 * DAY;
/** voids_of_others: at least this many games someone else recorded, taken back by one person in the window. */
export const VOIDS_OF_OTHERS_MIN = 3;
/** starter_new_names: more than this many names put on the roster by one game starter in one night. */
export const STARTER_NAMES_MAX = 5;
/**
 * One night, for starter_new_names: the server doesn't know a Club's time zone, so a pool day's 5 a.m. boundary can't
 * be placed - names put on the roster within 12 hours of each other are one night's, wherever the Club is.
 */
export const STARTER_NIGHT_MS = 12 * HOUR;
/** The daily email: at most once in this long (the sweep runs nightly on Workers, hourly on Node). */
export const FLAG_MAIL_EVERY_MS = 20 * HOUR;

/** The Activity filters a flag links to (/manage?club=<id>&show=activity&kind=<group>&actor=<userId>). */
export type ActivityGroup = 'recorded' | 'voids' | 'merges' | 'renames' | 'contacts' | 'roster' | 'imports';

export interface FlagPerson {
  userId: string;
  name: string;
  /** Their share of the evidence (games, events, names). */
  count: number;
  /** When it isn't the flag's own group (identity_changes: merges or contacts). */
  group?: ActivityGroup;
}

export interface FlagDetail {
  count: number;
  people: FlagPerson[];
  group: ActivityGroup;
  [field: string]: unknown;
}

export interface FlagReport {
  /** The codes up and not looked at - what a super manager has to look at (the array the pages always had). */
  flags: string[];
  /** The codes up but looked at, with nothing new behind them since ("Show reviewed"). */
  reviewedFlags: string[];
  /** Every code in either, with its details - and firstSeenAt, reviewedAt / reviewedBy. */
  flagDetails: Record<string, FlagDetail & { firstSeenAt: number | null; reviewedAt?: number; reviewedBy?: { userId: string; name: string } | null }>;
}

interface RawFlags {
  codes: string[];
  details: Record<string, FlagDetail>;
  evidence: Record<string, number>;
}

/** An account's name for these lists: its name, else its address before the @. */
const NAME_SQL = (u: string) => `COALESCE(NULLIF(TRIM(${u}.name), ''), substr(${u}.email, 1, instr(${u}.email, '@') - 1))`;
const IDS = 'SELECT j.value FROM json_each(?1) AS j';

/** Adds a person's share to a Club's code (people by most first). */
function person(map: Map<string, Map<string, FlagPerson[]>>, spaceId: string, code: string, p: FlagPerson): void {
  let byCode = map.get(spaceId);
  if (!byCode) map.set(spaceId, (byCode = new Map()));
  const list = byCode.get(code) ?? [];
  list.push(p);
  byCode.set(code, list);
}
const byMost = (a: FlagPerson, b: FlagPerson) => b.count - a.count || a.name.localeCompare(b.name);

// ---- the flags that point at a person ----

interface PersonFlag {
  spaceId: string;
  code: string;
  count: number;
  evidence: number;
  people: FlagPerson[];
  extra: Record<string, unknown>;
}

/** 'backup_merged': a backup's games merged into the Club in the window, by uploader (imports.uploaded_by). */
async function backupsMerged(db: SqlDatabase, ids: string[], now: number): Promise<PersonFlag[]> {
  const { results } = await db
    .prepare(
      `SELECT g.space_id, COALESCE(i.uploaded_by, g.recorded_by) AS user_id, ${NAME_SQL('u')} AS name, COUNT(*) AS n,
         COUNT(DISTINCT g.import_id) AS imports, MAX(COALESCE(i.merged_at, g.recorded_at)) AS newest
       FROM games g LEFT JOIN imports i ON i.id = g.import_id LEFT JOIN users u ON u.id = COALESCE(i.uploaded_by, g.recorded_by)
       WHERE g.space_id IN (${IDS}) AND g.source = 'import' AND g.recorded_at >= ?2
       GROUP BY g.space_id, COALESCE(i.uploaded_by, g.recorded_by)`,
    )
    .bind(JSON.stringify(ids), now - FLAG_WINDOW_MS)
    .all<{ space_id: string; user_id: string | null; name: string | null; n: number; imports: number; newest: number }>();
  return collect(results, 'backup_merged', (rows) => ({ imports: rows.reduce((s, r) => s + r.imports, 0) }));
}

/**
 * 'voids_of_others': games taken back by someone other than whoever recorded them, in the window - at least 3 by one
 * person. (Not a super manager's: taking back a made-up Club's games is their job.)
 */
async function voidsOfOthers(db: SqlDatabase, ids: string[], now: number): Promise<PersonFlag[]> {
  const { results } = await db
    .prepare(
      `SELECT g.space_id, g.voided_by AS user_id, ${NAME_SQL('u')} AS name, COUNT(*) AS n, MAX(g.voided_at) AS newest
       FROM games g LEFT JOIN users u ON u.id = g.voided_by
       WHERE g.space_id IN (${IDS}) AND g.voided_at >= ?2 AND g.voided_by IS NOT NULL
         AND (g.recorded_by IS NULL OR g.recorded_by <> g.voided_by)
         AND NOT EXISTS (SELECT 1 FROM super_managers sm WHERE sm.user_id = g.voided_by)
       GROUP BY g.space_id, g.voided_by HAVING COUNT(*) >= ?3`,
    )
    .bind(JSON.stringify(ids), now - FLAG_WINDOW_MS, VOIDS_OF_OTHERS_MIN)
    .all<{ space_id: string; user_id: string | null; name: string | null; n: number; newest: number }>();
  return collect(results, 'voids_of_others', () => ({}));
}

/**
 * 'identity_changes': players merged and contact details changed in the Club in the window (its own Activity:
 * players_merged, club_player_updated "contact"), by who did it - not as a super manager.
 */
async function identityChanges(db: SqlDatabase, ids: string[], now: number): Promise<PersonFlag[]> {
  const { results } = await db
    .prepare(
      `SELECT e.space_id, e.actor_user_id AS user_id, ${NAME_SQL('u')} AS name, COUNT(*) AS n, MAX(e.id) AS newest,
         SUM(e.type = 'players_merged') AS merges
       FROM space_events e LEFT JOIN users u ON u.id = e.actor_user_id
       WHERE e.space_id IN (${IDS}) AND e.created_at >= ?2 AND e.actor_user_id IS NOT NULL AND e.via_site_manager = 0
         AND (e.type = 'players_merged' OR (e.type = 'club_player_updated' AND (e.detail = 'contact' OR e.detail LIKE 'contact:%')))
       GROUP BY e.space_id, e.actor_user_id`,
    )
    .bind(JSON.stringify(ids), now - FLAG_WINDOW_MS)
    .all<{ space_id: string; user_id: string | null; name: string | null; n: number; newest: number; merges: number }>();
  const out = collect(results, 'identity_changes', (rows) => {
    const merges = rows.reduce((s, r) => s + r.merges, 0);
    return { merges, contacts: rows.reduce((s, r) => s + r.n, 0) - merges };
  });
  // (each person to the Activity of what they did most: merges, or contact changes)
  for (const f of out) {
    for (const p of f.people) {
      const r = results.find((x) => x.space_id === f.spaceId && x.user_id === p.userId);
      if (r) p.group = r.merges * 2 >= r.n ? 'merges' : 'contacts';
    }
  }
  return out;
}

/**
 * 'starter_new_names': a member whose role is 🎱 game starter who put more than 5 players on the roster in one night
 * (within 12 hours - STARTER_NIGHT_MS), in the window. Its evidence: the newest name that made a night go over.
 */
async function starterNewNames(db: SqlDatabase, ids: string[], now: number): Promise<PersonFlag[]> {
  const { results } = await db
    .prepare(
      `SELECT e.space_id, e.actor_user_id AS user_id, ${NAME_SQL('u')} AS name, e.id, e.created_at
       FROM space_events e
       JOIN space_members m ON m.space_id = e.space_id AND m.user_id = e.actor_user_id AND m.role = 'starter'
       LEFT JOIN users u ON u.id = e.actor_user_id
       WHERE e.space_id IN (${IDS}) AND e.type = 'club_player_added' AND e.created_at >= ?2 AND e.via_site_manager = 0
       ORDER BY e.space_id, e.actor_user_id, e.created_at, e.id LIMIT 20000`,
    )
    .bind(JSON.stringify(ids), now - FLAG_WINDOW_MS)
    .all<{ space_id: string; user_id: string; name: string | null; id: number; created_at: number }>();
  const groups = new Map<string, typeof results>();
  for (const r of results) {
    const k = `${r.space_id} ${r.user_id}`;
    const list = groups.get(k) ?? [];
    list.push(r);
    groups.set(k, list);
  }
  const bySpace = new Map<string, PersonFlag>();
  for (const list of groups.values()) {
    // (the most names in any 12 hours; the newest name that made a night go over 5)
    let most = 0;
    let evidence = 0;
    let at = 0;
    let from = 0;
    for (let i = 0; i < list.length; i++) {
      while (list[i]!.created_at - list[from]!.created_at > STARTER_NIGHT_MS) from++;
      const n = i - from + 1;
      if (n > STARTER_NAMES_MAX) {
        evidence = Math.max(evidence, list[i]!.id);
        at = list[i]!.created_at;
      }
      most = Math.max(most, n);
    }
    if (most <= STARTER_NAMES_MAX) continue;
    const first = list[0]!;
    const f = bySpace.get(first.space_id) ?? { spaceId: first.space_id, code: 'starter_new_names', count: 0, evidence: 0, people: [], extra: { at: 0 } };
    f.count = Math.max(f.count, most);
    f.evidence = Math.max(f.evidence, evidence);
    f.extra.at = Math.max(Number(f.extra.at), at);
    f.people.push({ userId: first.user_id, name: first.name ?? '', count: most });
    bySpace.set(first.space_id, f);
  }
  for (const f of bySpace.values()) f.people.sort(byMost);
  return [...bySpace.values()];
}

/**
 * 'backdated' (A2 - the signed-in night test: Raf's games dated weeks before the Club was made): the Club's games not
 * taken back dated before it existed, by who recorded them - a backup its creator or owner merged in aside (old dates
 * are a backup's point; anyone else's is held for the owner). Its evidence: the newest of them sent.
 */
async function backdatedGames(db: SqlDatabase, ids: string[]): Promise<PersonFlag[]> {
  const { results } = await db
    .prepare(
      `SELECT g.space_id, g.recorded_by AS user_id, ${NAME_SQL('u')} AS name, COUNT(*) AS n, MAX(g.recorded_at) AS newest
       FROM games g JOIN spaces s ON s.id = g.space_id LEFT JOIN users u ON u.id = g.recorded_by
       WHERE g.space_id IN (${IDS}) AND g.voided_at IS NULL AND g.played_at < s.created_at
         AND NOT (g.source = 'import' AND (g.recorded_by = s.created_by
           OR g.recorded_by IN (SELECT om.user_id FROM space_members om WHERE om.space_id = s.id AND om.role = 'owner')))
       GROUP BY g.space_id, g.recorded_by`,
    )
    .bind(JSON.stringify(ids))
    .all<{ space_id: string; user_id: string | null; name: string | null; n: number; newest: number }>();
  return collect(results, 'backdated', () => ({}));
}

/**
 * 'held_games' (A2, A10): ⏳ games waiting for the Club's owner - sent late, past 60 an hour, a backup - by who sent them,
 * with how many of each. Its evidence: the newest of them sent.
 */
async function heldGamesWaiting(db: SqlDatabase, ids: string[]): Promise<PersonFlag[]> {
  const { results } = await db
    .prepare(
      `SELECT g.space_id, g.recorded_by AS user_id, ${NAME_SQL('u')} AS name, COUNT(*) AS n, MAX(g.recorded_at) AS newest,
         SUM(g.held = 'late') AS late, SUM(g.held = 'burst') AS burst, SUM(g.held = 'import') AS imp
       FROM games g LEFT JOIN users u ON u.id = g.recorded_by
       WHERE g.space_id IN (${IDS}) AND g.held IS NOT NULL AND g.voided_at IS NULL
       GROUP BY g.space_id, g.recorded_by`,
    )
    .bind(JSON.stringify(ids))
    .all<{ space_id: string; user_id: string | null; name: string | null; n: number; newest: number; late: number; burst: number; imp: number }>();
  return collect(results, 'held_games', (rows) => ({
    late: rows.reduce((s, r) => s + r.late, 0),
    burst: rows.reduce((s, r) => s + r.burst, 0),
    import: rows.reduce((s, r) => s + r.imp, 0),
  }));
}

/**
 * 'player_disputes' (2026-12-09, the end of the evening - the owner's D4: "'🚩 This is wrong', which raises a flag for
 * the super admin"): players who said a line of "Changes to my record" in this Club is wrong, in the window - who said it
 * (the account), how many lines. Its evidence: the newest of them (record_disputes, migration 0018).
 */
async function playerDisputes(db: SqlDatabase, ids: string[], now: number): Promise<PersonFlag[]> {
  const { results } = await db
    .prepare(
      `SELECT d.space_id, d.user_id, ${NAME_SQL('u')} AS name, COUNT(*) AS n, MAX(d.created_at) AS newest
       FROM record_disputes d LEFT JOIN users u ON u.id = d.user_id
       WHERE d.space_id IN (${IDS}) AND d.created_at >= ?2
       GROUP BY d.space_id, d.user_id`,
    )
    .bind(JSON.stringify(ids), now - FLAG_WINDOW_MS)
    .all<{ space_id: string; user_id: string | null; name: string | null; n: number; newest: number }>();
  return collect(results, 'player_disputes', () => ({}));
}

/**
 * 'lookalike_names' (🔤 A8 - the signed-in night test: "Zое", a Cyrillic о and е, sat next to "Zoe" at #3 on the
 * Leaderboard): player names refused in the window - a look-alike of another player's on the roster, a word mixing
 * alphabets (the Activity's name_lookalike_refused, detail "lookalike" | "mixed") - by who tried, with how many of each.
 * A super manager's tries aside. Its evidence: the newest try.
 */
async function lookalikeNames(db: SqlDatabase, ids: string[], now: number): Promise<PersonFlag[]> {
  const { results } = await db
    .prepare(
      `SELECT e.space_id, e.actor_user_id AS user_id, ${NAME_SQL('u')} AS name, COUNT(*) AS n, MAX(e.id) AS newest,
         SUM(e.detail = 'lookalike') AS lookalike, SUM(e.detail = 'mixed') AS mixed
       FROM space_events e LEFT JOIN users u ON u.id = e.actor_user_id
       WHERE e.space_id IN (${IDS}) AND e.type = 'name_lookalike_refused' AND e.created_at >= ?2 AND e.via_site_manager = 0
       GROUP BY e.space_id, e.actor_user_id`,
    )
    .bind(JSON.stringify(ids), now - FLAG_WINDOW_MS)
    .all<{ space_id: string; user_id: string | null; name: string | null; n: number; newest: number; lookalike: number; mixed: number }>();
  return collect(results, 'lookalike_names', (rows) => ({
    lookalike: rows.reduce((s, r) => s + r.lookalike, 0),
    mixed: rows.reduce((s, r) => s + r.mixed, 0),
  }));
}

/** Rows of (Club, person, n, newest) → one flag per Club: its count, its people, its evidence (the newest). */
function collect<R extends { space_id: string; user_id: string | null; name: string | null; n: number; newest: number }>(
  rows: R[],
  code: string,
  extra: (rows: R[]) => Record<string, unknown>,
): PersonFlag[] {
  const bySpace = new Map<string, R[]>();
  for (const r of rows) {
    const list = bySpace.get(r.space_id) ?? [];
    list.push(r);
    bySpace.set(r.space_id, list);
  }
  return [...bySpace.entries()].map(([spaceId, list]) => ({
    spaceId,
    code,
    count: list.reduce((s, r) => s + r.n, 0),
    evidence: Math.max(...list.map((r) => Number(r.newest) || 0)),
    // (a person whose account is gone is counted, not named)
    people: list.filter((r) => r.user_id).map((r) => ({ userId: r.user_id!, name: r.name ?? '', count: r.n })).sort(byMost),
    extra: extra(list),
  }));
}

// ---- the Club's own flags, with their details ----

/**
 * 'burst': the hour with the most games per table, its tables and recorders; the evidence, the newest hour over.
 * (2026-12-09, migration 0017: games now carry their 🎱 virtual table - games.table_id, src/club-tables.ts - so a
 * "table" here could become COUNT(DISTINCT COALESCE(g.table_id, g.recorded_by)): one per real table, a manager scoring
 * two in turn counted twice. Left as it is until the boards in use send their table: older games have none.)
 */
async function burstDetail(db: SqlDatabase, spaceId: string): Promise<{ detail: FlagDetail; evidence: number } | null> {
  const { results } = await db
    .prepare(
      `SELECT hr, n, t FROM (
         SELECT g.played_at / ${HOUR} AS hr, COUNT(*) AS n, MAX(1, COUNT(DISTINCT g.recorded_by)) AS t FROM games g
         WHERE g.space_id = ?1 AND g.voided_at IS NULL GROUP BY g.played_at / ${HOUR})
       WHERE n * 1.0 / t > ?2 ORDER BY hr DESC LIMIT 5000`,
    )
    .bind(spaceId, BURST_PER_TABLE_HOUR)
    .all<{ hr: number; n: number; t: number }>();
  if (!results.length) return null;
  const top = results.reduce((a, b) => (b.n / b.t > a.n / a.t ? b : a));
  const at = top.hr * HOUR;
  const { results: who } = await db
    .prepare(
      `SELECT g.recorded_by AS user_id, ${NAME_SQL('u')} AS name, COUNT(*) AS n FROM games g LEFT JOIN users u ON u.id = g.recorded_by
       WHERE g.space_id = ?1 AND g.voided_at IS NULL AND g.played_at >= ?2 AND g.played_at < ?3 AND g.recorded_by IS NOT NULL
       GROUP BY g.recorded_by`,
    )
    .bind(spaceId, at, at + HOUR)
    .all<{ user_id: string; name: string | null; n: number }>();
  return {
    detail: {
      count: top.n,
      tables: top.t,
      perTable: Math.round((top.n / top.t) * 10) / 10,
      hourAt: at,
      hours: results.length,
      group: 'recorded',
      people: who.map((r) => ({ userId: r.user_id, name: r.name ?? '', count: r.n })).sort(byMost),
    },
    evidence: results[0]!.hr,
  };
}

/** The details and evidence of the Club's own flags (clubFlags), from its signals. */
function ownDetail(code: string, sig: ClubSignalsRow, createdAt: number): { detail: FlagDetail; evidence: number } | null {
  switch (code) {
    case 'no_contacts':
      return { detail: { count: sig.bare, roster: sig.roster, group: 'roster', people: [] }, evidence: sig.bare };
    case 'one_winner':
      return { detail: { count: sig.top_wins, games: sig.games, group: 'recorded', people: [] }, evidence: sig.top_wins };
    case 'isolated':
      return { detail: { count: sig.roster, group: 'roster', people: [] }, evidence: sig.roster };
    case 'new_busy':
      // (back after "✓ Looked at it" with every 30 more games in its first week)
      return { detail: { count: sig.games, createdAt, group: 'recorded', people: [] }, evidence: Math.floor(sig.games / 30) };
    default:
      return null;
  }
}

/** Every flag of these Clubs as it is now - before what anyone looked at. */
async function rawFlags(db: SqlDatabase, spaces: Array<{ id: string; createdAt: number }>, now: number): Promise<Map<string, RawFlags>> {
  const out = new Map<string, RawFlags>();
  if (!spaces.length) return out;
  const ids = spaces.map((s) => s.id);
  const signals = new Map((await clubSignals(db, ids)).map((g) => [g.space_id, g]));
  for (const s of spaces) {
    const raw: RawFlags = { codes: [], details: {}, evidence: {} };
    out.set(s.id, raw);
    const sig = signals.get(s.id);
    if (!sig) continue;
    for (const code of clubFlags(sig, s.createdAt, now)) {
      const d = code === 'burst' ? await burstDetail(db, s.id) : ownDetail(code, sig, s.createdAt);
      raw.codes.push(code);
      // (a code with no details here - another part's, until it adds them - still counts: evidence 1)
      if (d) {
        raw.details[code] = d.detail;
        raw.evidence[code] = d.evidence;
      } else {
        raw.evidence[code] = 1;
      }
    }
  }
  const people = [
    ...(await backupsMerged(db, ids, now)),
    ...(await voidsOfOthers(db, ids, now)),
    ...(await identityChanges(db, ids, now)),
    ...(await starterNewNames(db, ids, now)),
    ...(await backdatedGames(db, ids)),
    ...(await heldGamesWaiting(db, ids)),
    ...(await playerDisputes(db, ids, now)),
    ...(await lookalikeNames(db, ids, now)),
  ];
  for (const f of people) {
    const raw = out.get(f.spaceId);
    if (!raw) continue;
    raw.codes.push(f.code);
    raw.details[f.code] = { count: f.count, people: f.people, group: groupOf(f.code), ...f.extra };
    raw.evidence[f.code] = f.evidence;
  }
  for (const raw of out.values()) {
    for (const code of raw.codes) {
      if (raw.evidence[code] === undefined) {
        const d = raw.details[code];
        raw.evidence[code] = Number(d?.evidence ?? d?.count ?? 1) || 1;
      }
    }
  }
  return out;
}

function groupOf(code: string): ActivityGroup {
  switch (code) {
    case 'backup_merged':
      return 'imports';
    case 'voids_of_others':
    case 'player_disputes':
      return 'voids';
    case 'identity_changes':
      return 'merges';
    case 'starter_new_names':
    case 'lookalike_names':
    case 'no_contacts':
    case 'isolated':
      return 'roster';
    default:
      return 'recorded';
  }
}

interface StateRow {
  space_id: string;
  code: string;
  first_seen_at: number;
  evidence: number;
  emailed_at: number | null;
  reviewed_at: number | null;
  reviewed_by: string | null;
  reviewed_evidence: number | null;
  reviewer_name: string | null;
}

async function stateOf(db: SqlDatabase, ids: string[]): Promise<Map<string, StateRow>> {
  if (!ids.length) return new Map();
  const { results } = await db
    .prepare(
      `SELECT f.space_id, f.code, f.first_seen_at, f.evidence, f.emailed_at, f.reviewed_at, f.reviewed_by, f.reviewed_evidence,
         ${NAME_SQL('u')} AS reviewer_name
       FROM club_flag_state f LEFT JOIN users u ON u.id = f.reviewed_by WHERE f.space_id IN (${IDS})`,
    )
    .bind(JSON.stringify(ids))
    .all<StateRow>();
  return new Map(results.map((r) => [`${r.space_id} ${r.code}`, r]));
}

/** Looked at, with nothing new since: its evidence no more than it was then. */
function hidden(state: StateRow | undefined, evidence: number): boolean {
  return !!state && state.reviewed_at !== null && state.reviewed_evidence !== null && evidence <= state.reviewed_evidence;
}

/** The 🚩 flags of these Clubs, as super managers see them (GET /admin/spaces). */
export async function clubFlagReports(db: SqlDatabase, spaces: Array<{ id: string; createdAt: number }>, now: number): Promise<Map<string, FlagReport>> {
  const raw = await rawFlags(db, spaces, now);
  const state = await stateOf(db, spaces.map((s) => s.id));
  const out = new Map<string, FlagReport>();
  for (const [id, r] of raw) {
    const report: FlagReport = { flags: [], reviewedFlags: [], flagDetails: {} };
    for (const code of r.codes) {
      const st = state.get(`${id} ${code}`);
      const quiet = hidden(st, r.evidence[code]!);
      (quiet ? report.reviewedFlags : report.flags).push(code);
      const base = r.details[code] ?? { count: 1, people: [], group: groupOf(code) };
      report.flagDetails[code] = {
        ...base,
        firstSeenAt: st?.first_seen_at ?? null,
        ...(st && st.reviewed_at !== null
          ? { reviewedAt: st.reviewed_at, reviewedBy: st.reviewed_by ? { userId: st.reviewed_by, name: st.reviewer_name ?? '' } : null }
          : {}),
      };
    }
    out.set(id, report);
  }
  return out;
}

/**
 * "✓ Looked at it": the flag's evidence now kept as looked at by `userId` - hidden until it grows. false when the flag
 * isn't up on the Club now.
 */
export async function reviewFlag(db: SqlDatabase, space: { id: string; createdAt: number }, code: string, userId: string, now: number): Promise<boolean> {
  const raw = (await rawFlags(db, [space], now)).get(space.id);
  if (!raw || !raw.codes.includes(code)) return false;
  const evidence = raw.evidence[code]!;
  await db
    .prepare(
      `INSERT INTO club_flag_state (space_id, code, first_seen_at, evidence, reviewed_at, reviewed_by, reviewed_evidence)
       VALUES (?1, ?2, ?3, ?4, ?3, ?5, ?4)
       ON CONFLICT (space_id, code) DO UPDATE SET evidence = excluded.evidence, reviewed_at = excluded.reviewed_at,
         reviewed_by = excluded.reviewed_by, reviewed_evidence = excluded.reviewed_evidence`,
    )
    .bind(space.id, code, now, evidence, userId)
    .run();
  return true;
}

/** "Show it again": a look taken back. false when the flag wasn't looked at. */
export async function reopenFlag(db: SqlDatabase, spaceId: string, code: string): Promise<boolean> {
  const r = await db
    .prepare('UPDATE club_flag_state SET reviewed_at = NULL, reviewed_by = NULL, reviewed_evidence = NULL WHERE space_id = ?1 AND code = ?2 AND reviewed_at IS NOT NULL')
    .bind(spaceId, code)
    .run();
  return r.meta.changes >= 1;
}

// ---- the nightly sweep and the daily email ----

export interface NewFlag {
  spaceId: string;
  serial: string | null;
  code: string;
}

/**
 * Every live Club's flags written down (club_flag_state): a new one is first seen now; one looked at whose evidence
 * grew is new again (first seen now, not emailed yet); one gone is dropped unless it was looked at. Answers the flags
 * up now, not looked at (or with something new), that no email has told the super managers of yet.
 */
export async function refreshFlagState(db: SqlDatabase, now: number, maxClubs = 5_000): Promise<NewFlag[]> {
  const fresh: NewFlag[] = [];
  let after: [number, string] = [0, ''];
  for (let seen = 0; seen < maxClubs; ) {
    const { results: page } = await db
      .prepare(
        `SELECT id, created_at, serial FROM spaces WHERE deleted_at IS NULL AND (created_at > ?1 OR (created_at = ?1 AND id > ?2))
         ORDER BY created_at, id LIMIT 100`,
      )
      .bind(after[0], after[1])
      .all<{ id: string; created_at: number; serial: number | null }>();
    if (!page.length) break;
    seen += page.length;
    const last = page[page.length - 1]!;
    after = [last.created_at, last.id];
    const raw = await rawFlags(db, page.map((s) => ({ id: s.id, createdAt: s.created_at })), now);
    const pairs: Array<[string, string, number]> = [];
    for (const [id, r] of raw) for (const code of r.codes) pairs.push([id, code, r.evidence[code]!]);
    const ids = JSON.stringify(page.map((s) => s.id));
    await db.batch([
      // (back after a look - it was hidden, its evidence grew past what was looked at: first seen again, to be emailed)
      db
        .prepare(
          `INSERT INTO club_flag_state (space_id, code, first_seen_at, evidence)
           SELECT json_extract(j.value, '$[0]'), json_extract(j.value, '$[1]'), ?2, json_extract(j.value, '$[2]') FROM json_each(?1) AS j WHERE true
           ON CONFLICT (space_id, code) DO UPDATE SET
             first_seen_at = CASE WHEN club_flag_state.reviewed_at IS NOT NULL AND club_flag_state.evidence <= club_flag_state.reviewed_evidence
                 AND excluded.evidence > club_flag_state.reviewed_evidence THEN excluded.first_seen_at ELSE club_flag_state.first_seen_at END,
             emailed_at = CASE WHEN club_flag_state.reviewed_at IS NOT NULL AND club_flag_state.evidence <= club_flag_state.reviewed_evidence
                 AND excluded.evidence > club_flag_state.reviewed_evidence THEN NULL ELSE club_flag_state.emailed_at END,
             evidence = excluded.evidence`,
        )
        .bind(JSON.stringify(pairs), now),
      db
        .prepare(
          `DELETE FROM club_flag_state WHERE space_id IN (SELECT j.value FROM json_each(?1) AS j) AND reviewed_at IS NULL
             AND NOT EXISTS (SELECT 1 FROM json_each(?2) AS p WHERE json_extract(p.value, '$[0]') = club_flag_state.space_id AND json_extract(p.value, '$[1]') = club_flag_state.code)`,
        )
        .bind(ids, JSON.stringify(pairs)),
    ]);
    const state = await stateOf(db, page.map((s) => s.id));
    for (const [id, code, evidence] of pairs) {
      const st = state.get(`${id} ${code}`);
      if (!st || st.emailed_at !== null || hidden(st, evidence)) continue;
      fresh.push({ spaceId: id, serial: formatSerial(page.find((s) => s.id === id)?.serial ?? null), code });
    }
    if (page.length < 100) break;
  }
  return fresh;
}

/**
 * The daily email (A10): the flags new since the last one, to every super manager whose rights are on - at most once
 * in 20 hours, and only when something is new. Clubs by their number, flags in our own words: never a name or other
 * text someone typed (anyone can make a Club called anything - src/email.ts). Answers how many were told.
 */
export async function noticeClubFlags(db: SqlDatabase, config: Config, email: EmailSender, now: number): Promise<number> {
  const fresh = await refreshFlagState(db, now);
  if (!fresh.length) return 0;
  const to = (await listSuperManagers(db)).filter((r) => superManagerActive(config, r)).map((r) => r.email.toLowerCase());
  if (!to.length) return 0;
  // (today's email claimed in one statement: two sweeps at once send it once)
  const claimed = await db
    .prepare(
      `INSERT INTO club_flag_mail (id, sent_at) VALUES (1, ?1)
       ON CONFLICT (id) DO UPDATE SET sent_at = excluded.sent_at WHERE club_flag_mail.sent_at <= ?2
       RETURNING sent_at`,
    )
    .bind(now, now - FLAG_MAIL_EVERY_MS)
    .first<{ sent_at: number }>();
  if (!claimed) return 0;
  const clubs = new Map<string, { serial: string | null; flags: string[] }>();
  for (const f of fresh) {
    const c = clubs.get(f.spaceId) ?? { serial: f.serial, flags: [] };
    c.flags.push(f.code);
    clubs.set(f.spaceId, c);
  }
  let told = 0;
  for (const address of [...new Set(to)]) {
    try {
      await email.send(clubFlagsEmail(address, `${config.appOrigin}/admin`, [...clubs.values()]));
      told++;
    } catch (err) {
      console.error('[accounts] 🚩 flags email failed:', err instanceof Error ? err.message : 'unknown error');
    }
  }
  await db
    .prepare(
      `UPDATE club_flag_state SET emailed_at = ?2 WHERE emailed_at IS NULL
         AND EXISTS (SELECT 1 FROM json_each(?1) AS p WHERE json_extract(p.value, '$[0]') = club_flag_state.space_id AND json_extract(p.value, '$[1]') = club_flag_state.code)`,
    )
    .bind(JSON.stringify(fresh.map((f) => [f.spaceId, f.code])), now)
    .run();
  return told;
}

// ---- ✅ / ⏳ / 🚫: who changed a Club's ratings last ----

export interface RatingsChange {
  by: { userId: string; name: string } | null;
  at: number;
  to: string | null;
}

/**
 * "Approved by Sam, Dec 9 3:25 AM" (A12.4): the latest space_ratings_changed of each of these Clubs - who, when, and
 * the mode it went to (its detail, "pending->counted").
 */
export async function ratingsChanges(db: SqlDatabase, ids: string[]): Promise<Map<string, RatingsChange>> {
  if (!ids.length) return new Map();
  const { results } = await db
    .prepare(
      `SELECT e.space_id, e.actor_user_id, e.created_at, e.detail, ${NAME_SQL('u')} AS name
       FROM space_events e LEFT JOIN users u ON u.id = e.actor_user_id
       WHERE e.id IN (SELECT MAX(x.id) FROM space_events x WHERE x.type = 'space_ratings_changed' AND x.space_id IN (${IDS}) GROUP BY x.space_id)`,
    )
    .bind(JSON.stringify(ids))
    .all<{ space_id: string; actor_user_id: string | null; created_at: number; detail: string | null; name: string | null }>();
  return new Map(
    results.map((r) => {
      const to = r.detail ? (r.detail.split('->')[1] ?? null) : null;
      return [r.space_id, { by: r.actor_user_id ? { userId: r.actor_user_id, name: r.name ?? '' } : null, at: r.created_at, to: to && ['counted', 'pending', 'excluded'].includes(to) ? to : null }];
    }),
  );
}
