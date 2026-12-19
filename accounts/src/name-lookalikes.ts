// 🔤 Look-alike player names, refused, and near ones, offered (2026-12-09, the signed-in night test: "Zое" - with a
// Cyrillic о and е - sat next to "Zoe" at #3 on the Leaderboard and searching "Zo" didn't find it; "BigEd" was accepted
// next to "Big Ed" without a question - the owner's A8). The rules are js/lib/name-lookalikes.js itself, the file the
// pages and the app run (loaded the way src/rating.ts loads js/lib/rating.js: the default import only - Node can't see
// names through the UMD wrapper, and wrangler's esbuild bundles it as CommonJS):
//   * a word mixing Latin letters with Cyrillic or Greek ones is refused wherever a player's name is read
//     (src/validate.ts readPlayerName: 400 invalid_input, details.reason "mixed_scripts");
//   * a name that looks like another active player's on the Club's roster - the same skeleton, not the same name - is
//     refused on adding, renaming and an import's merge (409 name_lookalike, details.like: that player's name);
//   * each refusal goes into the Club's Activity (name_lookalike_refused, detail "mixed" | "lookalike" - never the
//     name typed), and the 🚩 flag lookalike_names (src/club-flags.ts) names who tried;
//   * 👥 Every player finds names by their skeleton ("Zo" finds "Zое"): players.name_skel / club_players.name_skel
//     (migration 0016), written with each name here, filled in batches for the rows written before or by a write that
//     changed a name without it (fillNameSkeletons: the nightly job, and the first search that finds some missing);
//   * the candidates of an Add (POST /spaces/:id/players/candidates) include the players near the name typed on the
//     rosters of the caller's own Clubs ("BigEd" → Big Ed: nearRosterPlayers).
// Nothing here is imported from src/club-store.ts or src/club-validate.ts: src/validate.ts imports this file.
import lookalikes from '../../js/lib/name-lookalikes.js';
import type { SqlDatabase } from './db.ts';
import { ApiError } from './errors.ts';

/** What a name looks like (NFKC, look-alike letters folded into Latin, lower case, invisible marks gone). */
export function skeleton(name: string): string {
  return lookalikes.skeleton(name);
}
/** The first word mixing Latin letters with Cyrillic or Greek ones, or null. */
export function mixedScriptWord(name: string): string | null {
  return lookalikes.mixedScriptWord(name);
}
/** The same skeleton, not the same name. */
export function looksAlike(a: string, b: string): boolean {
  return lookalikes.looksAlike(a, b);
}
/** The same skeleton once accents, spaces, hyphens, apostrophes and dots are left out - not the same name. */
export function isNear(a: string, b: string): boolean {
  return lookalikes.isNear(a, b);
}

/** 400: a word of the name mixes alphabets (details.reason "mixed_scripts" - what the pages say it with). */
export function mixedScriptsError(field: string): ApiError {
  return new ApiError(400, 'invalid_input', 'A word in that name mixes Latin letters with Cyrillic or Greek ones: type it in one alphabet.', {
    field,
    details: { reason: 'mixed_scripts' },
  });
}

/** 409: "Zое looks like Zoe" - `like`, the roster's name, in details. */
export function lookalikeError(name: string, like: string, field: string): ApiError {
  return new ApiError(409, 'name_lookalike', `${name} looks like ${like}`, { field, details: { like } });
}

/**
 * The active player on this Club's roster whose name looks like `name` (looksAlike), other than `exceptPlayerId` - or
 * null. A place waiting for an Accept counts (it holds the name, as the unique index has it). The skeletons kept do
 * the finding; a row whose skeleton isn't filled yet is compared here.
 */
export async function rosterLookalike(
  db: SqlDatabase,
  spaceId: string,
  name: string,
  exceptPlayerId: string | null = null,
): Promise<{ playerId: string; name: string } | null> {
  const skel = skeleton(name);
  if (skel === '') return null;
  const { results } = await db
    .prepare(
      `SELECT player_id, name FROM club_players
       WHERE space_id = ?1 AND active = 1 AND declined_at IS NULL AND (name_skel = ?2 OR name_skel IS NULL) AND (?3 IS NULL OR player_id <> ?3)
       ORDER BY added_at, player_id LIMIT 5000`,
    )
    .bind(spaceId, skel, exceptPlayerId)
    .all<{ player_id: string; name: string }>();
  const hit = results.find((r) => looksAlike(name, r.name));
  return hit ? { playerId: hit.player_id, name: hit.name } : null;
}

/** A candidate near the name asked about (the shape of src/club-store.ts CandidateRow, matched by name), with the
 * roster name it was found under. */
export interface NearCandidateRow {
  id: string;
  display_name: string;
  email_norm: string | null;
  phone_norm: string | null;
  user_id: string | null;
  by_email: number;
  by_phone: number;
  by_name: number;
  near_name: string;
}

/**
 * The players near `name` (isNear: "BigEd" → "Big Ed", "Marc Andre" → "Marc-André", a look-alike too) on the rosters
 * the caller may look through for an Add (A6.3's privacy rule - only the caller's own Clubs): the live Clubs they own
 * or manage, and this Club (a super manager's included). Places they hold only, never one waiting for an Accept; never
 * a merged player, never one in the 🪦 Graveyard; not those already in `exclude`. At most `limit`, the oldest place
 * first.
 */
export async function nearRosterPlayers(
  db: SqlDatabase,
  input: { userId: string; spaceId: string; name: string; exclude: readonly string[]; limit?: number },
): Promise<NearCandidateRow[]> {
  const { results } = await db
    .prepare(
      `SELECT cp.player_id, cp.name FROM club_players cp JOIN spaces s ON s.id = cp.space_id AND s.deleted_at IS NULL
       WHERE (cp.space_id = ?2 OR EXISTS (SELECT 1 FROM space_members m WHERE m.space_id = cp.space_id AND m.user_id = ?1 AND m.role IN ('owner', 'manager')))
         AND cp.pending_since IS NULL AND cp.left_at IS NULL AND cp.declined_at IS NULL
       ORDER BY cp.space_id = ?2 DESC, cp.added_at, cp.player_id LIMIT 20000`,
    )
    .bind(input.userId, input.spaceId)
    .all<{ player_id: string; name: string }>();
  const found = new Map<string, string>();
  for (const r of results) {
    if (found.size >= (input.limit ?? 10)) break;
    if (input.exclude.includes(r.player_id) || found.has(r.player_id)) continue;
    if (isNear(input.name, r.name)) found.set(r.player_id, r.name);
  }
  if (found.size === 0) return [];
  const { results: players } = await db
    .prepare(
      `SELECT p.id, p.display_name, p.email_norm, p.phone_norm, p.user_id FROM players p
       WHERE p.id IN (SELECT j.value FROM json_each(?1) AS j) AND p.merged_into IS NULL
         AND NOT EXISTS (SELECT 1 FROM player_graveyard pg WHERE pg.player_id = p.id)`,
    )
    .bind(JSON.stringify([...found.keys()]))
    .all<{ id: string; display_name: string; email_norm: string | null; phone_norm: string | null; user_id: string | null }>();
  const byId = new Map(players.map((p) => [p.id, p]));
  return [...found.entries()]
    .filter(([id]) => byId.has(id))
    .map(([id, nearName]) => ({ ...byId.get(id)!, by_email: 0, by_phone: 0, by_name: 1, near_name: nearName }));
}

/** How many rows a batch of fillNameSkeletons reads (one UPDATE of that many from a json_each). */
const SKELETON_BATCH = 500;

/**
 * Fills the skeletons still missing (players.name_skel, club_players.name_skel - migration 0016), a batch at a time, at
 * most `maxRows` of each table: the rows written before the migration, and those a write that changed a name without
 * them left empty (its triggers). Answers how many of the two tables still have some missing (0: none).
 */
export async function fillNameSkeletons(db: SqlDatabase, maxRows = 20_000): Promise<number> {
  let left = 0;
  for (const t of [
    { select: 'SELECT id AS k1, NULL AS k2, display_name AS name FROM players WHERE name_skel IS NULL LIMIT ?1', update: `UPDATE players SET name_skel = json_extract(j.value, '$[2]') FROM json_each(?1) AS j WHERE players.id = json_extract(j.value, '$[0]') AND players.display_name = json_extract(j.value, '$[3]') AND players.name_skel IS NULL` },
    { select: 'SELECT space_id AS k1, player_id AS k2, name FROM club_players WHERE name_skel IS NULL LIMIT ?1', update: `UPDATE club_players SET name_skel = json_extract(j.value, '$[2]') FROM json_each(?1) AS j WHERE club_players.space_id = json_extract(j.value, '$[0]') AND club_players.player_id = json_extract(j.value, '$[1]') AND club_players.name = json_extract(j.value, '$[3]') AND club_players.name_skel IS NULL` },
  ]) {
    let all = false;
    for (let done = 0; done < maxRows; ) {
      const { results } = await db.prepare(t.select).bind(SKELETON_BATCH).all<{ k1: string; k2: string | null; name: string }>();
      if (results.length === 0) {
        all = true;
        break;
      }
      // (the name read is part of the match: one renamed in between keeps its empty skeleton, for the next batch)
      const r = await db.prepare(t.update).bind(JSON.stringify(results.map((x) => [x.k1, x.k2, skeleton(x.name), x.name]))).run();
      done += results.length;
      if (r.meta.changes === 0) break; // (all renamed meanwhile - or a database that took none: no endless loop)
    }
    if (!all) left += (await db.prepare(t.select).bind(1).all()).results.length;
  }
  return left;
}
