// 💰 Gambling in a Club (2026-12-30 - migration 0020; the money rules are the app's, js/lib/gambling.js: the loser of a
// game between two players marked 💰 owes the winner its win, plus the balls left hanging). Registered by src/clubs.ts:
//   GET  /spaces/:spaceId/gambling                       what this caller may see: the prices, who plays for money, the
//                                                        games between them (with the Club's corrections), the payments
//   POST /spaces/:spaceId/gambling/settings              { countBalls?, ballPrice?, winPrices?, currency?, from? }
//   POST /spaces/:spaceId/gambling/players               { playerId, on }: who plays for money
//   POST /spaces/:spaceId/gambling/games/:gameId         { ballsLeft?, excluded? }: a game's correction for the money
//                                                        count - the game itself is not changed
//   POST /spaces/:spaceId/gambling/payments              { from, to, amount, all? }: a payment
//   POST /spaces/:spaceId/gambling/payments/:id/remove   a payment taken back
//   GET  /gambling/clubs                                 the Clubs with money games - a super manager's "filter by clubs"
// Who (the owner, 2026-12-30): a player sees their own games and payments only ("concerning their name"); the Club's
// owner and managers see all of it ("club admins can see all names for their club") and set the prices, who plays and
// the corrections; super managers see every Club's ("all names or filter by clubs"). A payment is recorded - or taken
// back - by the owner, a manager, or one of the two players it's between ("managers and the two players can record
// payments"). Money goes in and out in the Club's units ($1.50), and is kept in cents.
import type { Hono } from 'hono';
import type { AppEnv, Ctx } from './app.ts';
import { isId, newId } from './crypto.ts';
import { ApiError, forbidden, invalidInput, notFound } from './errors.ts';
import { myPlayer } from './club-store.ts';
import { optionalBool, optionalInt, optionalNumber } from './club-validate.ts';
import type { SqlDatabase } from './db.ts';
import type { Access } from './spaces.ts';
import type { ClubTools } from './clubs.ts';
import type { JsonObject } from './validate.ts';

/** The games handed back at most (the latest), and the Clubs listed for a super manager. */
const MAX_GAMBLING_GAMES = 5_000;
const MAX_GAMBLING_CLUBS = 500;
/** A price or a payment: up to a million, to the cent. */
const MAX_MONEY = 1_000_000;
const GAME_TYPE = /^[a-z0-9]{1,32}$/;
const DAY = /^\d{4}-\d\d-\d\d$/;

interface SettingsRow {
  count_balls: number;
  ball_cents: number;
  win_prices: string;
  currency: string;
  from_day: string | null;
}
interface PaymentRow {
  id: string;
  from_player: string;
  to_player: string;
  amount_cents: number;
  all_of_it: number;
  paid_at: number;
  recorded_by: string | null;
}
interface GameRow {
  id: string;
  played_at: number;
  game_type: string | null;
  game_label: string | null;
  balls_left: number | null;
  player_id: string;
  won: number;
  name: string;
  fix_balls: number | null;
  excluded: number | null;
}

const cents = (x: number) => Math.round(x * 100);

function settingsJson(r: SettingsRow | null) {
  if (!r) return { countBalls: true, ballPrice: 1, winPrices: {} as Record<string, number>, currency: '$', from: '' };
  const winPrices: Record<string, number> = {};
  try {
    const o = JSON.parse(r.win_prices) as Record<string, unknown>;
    for (const k of Object.keys(o)) if (GAME_TYPE.test(k) && Number.isSafeInteger(o[k])) winPrices[k] = (o[k] as number) / 100;
  } catch {
    // (the column is json_valid: nothing to read is an empty map)
  }
  return { countBalls: r.count_balls === 1, ballPrice: r.ball_cents / 100, winPrices, currency: r.currency, from: r.from_day ?? '' };
}

/** Each id as the player it is now - through merges (players.merged_into); an id with no player left out. */
async function currentIds(db: SqlDatabase, ids: string[]): Promise<Map<string, string>> {
  const into = new Map<string, string | null>();
  let todo = [...new Set(ids)];
  for (let hop = 0; todo.length && hop < 20; hop++) {
    const { results } = await db
      .prepare('SELECT id, merged_into FROM players WHERE id IN (SELECT j.value FROM json_each(?1) AS j)')
      .bind(JSON.stringify(todo))
      .all<{ id: string; merged_into: string | null }>();
    todo = [];
    for (const r of results) {
      into.set(r.id, r.merged_into);
      if (r.merged_into && !into.has(r.merged_into)) todo.push(r.merged_into);
    }
  }
  const out = new Map<string, string>();
  for (const id of new Set(ids)) {
    let cur: string | null | undefined = id;
    for (let i = 0; i < 20 && cur && into.get(cur); i++) cur = into.get(cur);
    if (cur && into.has(cur) && !into.get(cur)) out.set(id, cur);
  }
  return out;
}

/** Is this player (as they are now) on the Club's roster. */
async function onRoster(db: SqlDatabase, spaceId: string, playerId: string): Promise<boolean> {
  return !!(await db.prepare('SELECT 1 AS x FROM club_players WHERE space_id = ?1 AND player_id = ?2').bind(spaceId, playerId).first());
}

/** A money amount from the body: more than 0 (or 0 when allowed), up to a million, to the cent. */
function money(body: JsonObject, field: string, zeroOk: boolean): number | null {
  const v = optionalNumber(body, field, 0, MAX_MONEY);
  if (v === null) return null;
  if (!zeroOk && cents(v) < 1) throw invalidInput(field, `${field} must be more than 0.`);
  return cents(v);
}

export function registerGamblingRoutes(app: Hono<AppEnv, any, any>, t: ClubTools): void {
  const { h } = t;
  const db = (c: Ctx) => h.deps(c).db;
  const now = (c: Ctx) => h.deps(c).now();
  const param = (c: Ctx, name: string) => c.req.param(name) as string | undefined;

  /** The caller's own player (as they are now), or null. */
  const me = async (c: Ctx, a: Access) => (await myPlayer(db(c), a.user.id))?.id ?? null;

  // What this caller may see of the Club's money games.
  async function view(c: Ctx, a: Access) {
    const d = db(c);
    const spaceId = a.space.id;
    const all = t.can(a, 'members');
    const mine = await me(c, a);
    const settings = await d
      .prepare('SELECT count_balls, ball_cents, win_prices, currency, from_day FROM gambling_settings WHERE space_id = ?1')
      .bind(spaceId)
      .first<SettingsRow>();
    const markedRows = (await d.prepare('SELECT player_id FROM gambling_players WHERE space_id = ?1').bind(spaceId).all<{ player_id: string }>()).results;
    const payRows = (
      await d
        .prepare(
          `SELECT id, from_player, to_player, amount_cents, all_of_it, paid_at, recorded_by FROM gambling_payments
           WHERE space_id = ?1 AND removed_at IS NULL ORDER BY paid_at, rowid`,
        )
        .bind(spaceId)
        .all<PaymentRow>()
    ).results;
    const ids = await currentIds(d, [...markedRows.map((r) => r.player_id), ...payRows.flatMap((p) => [p.from_player, p.to_player])]);
    const marked = [...new Set(markedRows.map((r) => ids.get(r.player_id)).filter((x): x is string => !!x))];
    const markedSet = new Set(marked);
    // the Club's counted games with a marked player in them, each with its players (the latest MAX_GAMBLING_GAMES)
    const byGame = new Map<string, { row: GameRow; winners: string[]; losers: string[] }>();
    const names = new Map<string, string>();
    if (marked.length) {
      const { results } = await d
        .prepare(
          `SELECT g.id, g.played_at, g.game_type, g.game_label, g.balls_left, gp.player_id, gp.won, gp.name,
             gg.balls_left AS fix_balls, gg.excluded
           FROM games g JOIN game_players gp ON gp.game_id = g.id
           LEFT JOIN gambling_games gg ON gg.space_id = g.space_id AND gg.game_id = g.id
           WHERE g.space_id = ?1 AND g.voided_at IS NULL AND g.held IS NULL
             AND g.id IN (SELECT m.game_id FROM game_players m WHERE m.player_id IN (SELECT j.value FROM json_each(?2) AS j))
           ORDER BY g.played_at, g.ord, g.id`,
        )
        .bind(spaceId, JSON.stringify(marked))
        .all<GameRow>();
      for (const r of results) {
        const e = byGame.get(r.id) ?? { row: r, winners: [], losers: [] };
        (r.won === 1 ? e.winners : e.losers).push(r.player_id);
        byGame.set(r.id, e);
        if (!names.has(r.player_id)) names.set(r.player_id, r.name);
      }
    }
    // (a game counts between two marked players: one on each side)
    let games = [...byGame.values()].filter((e) => e.winners.some((p) => markedSet.has(p)) && e.losers.some((p) => markedSet.has(p)));
    let payments = payRows
      .map((p) => ({ row: p, from: ids.get(p.from_player), to: ids.get(p.to_player) }))
      .filter((p): p is { row: PaymentRow; from: string; to: string } => !!p.from && !!p.to && p.from !== p.to);
    let players = marked;
    if (!all) {
      // a player: their own name's lines only
      games = mine ? games.filter((e) => e.winners.includes(mine) || e.losers.includes(mine)) : [];
      payments = mine ? payments.filter((p) => p.from === mine || p.to === mine) : [];
      const seen = new Set<string>(mine && markedSet.has(mine) ? [mine] : []);
      for (const e of games) for (const p of [...e.winners, ...e.losers]) if (markedSet.has(p)) seen.add(p);
      players = marked.filter((p) => seen.has(p));
    }
    games = games.slice(-MAX_GAMBLING_GAMES);
    // the names: as the Club's roster has them now (else as the game had them)
    const wanted = [...new Set([...players, ...games.flatMap((e) => [...e.winners, ...e.losers]), ...payments.flatMap((p) => [p.from, p.to]), ...(mine ? [mine] : [])])];
    if (wanted.length) {
      const { results } = await d
        .prepare('SELECT player_id, name FROM club_players WHERE space_id = ?1 AND player_id IN (SELECT j.value FROM json_each(?2) AS j)')
        .bind(spaceId, JSON.stringify(wanted))
        .all<{ player_id: string; name: string }>();
      for (const r of results) names.set(r.player_id, r.name);
    }
    const write = t.can(a, 'write');
    return {
      club: { id: spaceId, name: a.space.name },
      settings: settingsJson(settings),
      players: players.map((p) => ({ playerId: p, name: names.get(p) ?? '' })),
      games: games.map((e) => ({
        gameId: e.row.id,
        playedAt: e.row.played_at,
        gameType: e.row.game_type ?? '',
        gameLabel: e.row.game_label ?? '',
        winners: e.winners,
        losers: e.losers,
        ballsLeft: e.row.fix_balls ?? e.row.balls_left,
        gameBallsLeft: e.row.balls_left,
        fixed: e.row.fix_balls !== null,
        excluded: e.row.excluded === 1,
      })),
      payments: payments.map((p) => ({
        id: p.row.id,
        from: p.from,
        to: p.to,
        amount: p.row.amount_cents / 100,
        all: p.row.all_of_it === 1,
        paidAt: p.row.paid_at,
        mine: p.row.recorded_by === a.user.id,
      })),
      names: Object.fromEntries(wanted.map((p) => [p, names.get(p) ?? ''])),
      me: mine,
      sees: all ? 'all' : 'mine',
      may: { settings: write, players: write, games: write, pay: write ? 'all' : mine ? 'mine' : 'none' },
    };
  }

  // (may this caller record - or take back - a payment between these two: the owner, a manager, or one of them)
  async function mayPay(c: Ctx, a: Access, from: string, to: string): Promise<boolean> {
    if (t.can(a, 'write')) return true;
    const mine = await me(c, a);
    return !!mine && (mine === from || mine === to);
  }

  app.get('/spaces/:spaceId/gambling', async (c) => {
    const who = await t.signedIn(c);
    await t.readLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'read');
    return c.json(await view(c, a));
  });

  app.post('/spaces/:spaceId/gambling/settings', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'write');
    const body = await t.input(c, ['countBalls', 'ballPrice', 'winPrices', 'currency', 'from']);
    const d = db(c);
    const was = await d
      .prepare('SELECT count_balls, ball_cents, win_prices, currency, from_day FROM gambling_settings WHERE space_id = ?1')
      .bind(a.space.id)
      .first<SettingsRow>();
    const countBalls = optionalBool(body, 'countBalls') ?? (was ? was.count_balls === 1 : true);
    const ball = money(body, 'ballPrice', true) ?? (was ? was.ball_cents : 100);
    let winPrices = was ? was.win_prices : '{}';
    if (body.winPrices !== undefined) {
      const o = body.winPrices;
      if (!o || typeof o !== 'object' || Array.isArray(o)) throw invalidInput('winPrices', 'winPrices is { "<game type>": price }.');
      const out: Record<string, number> = {};
      const keys = Object.keys(o);
      if (keys.length > 64) throw invalidInput('winPrices', 'At most 64 game types.');
      for (const k of keys) {
        if (!GAME_TYPE.test(k)) throw invalidInput('winPrices', `"${k.slice(0, 32)}" isn't a game type.`);
        const v = (o as Record<string, unknown>)[k];
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > MAX_MONEY) throw invalidInput('winPrices', `A price is a number from 0 to ${MAX_MONEY}.`);
        out[k] = cents(v);
      }
      winPrices = JSON.stringify(out);
    }
    let currency = was ? was.currency : '$';
    if (body.currency !== undefined) {
      const s = typeof body.currency === 'string' ? body.currency.trim() : '';
      if (!s || [...s].length > 3 || /[\u0000-\u001f\u007f<>"'&\\]/.test(s)) throw invalidInput('currency', 'The money sign is 1-3 characters ($, €, CHF...).');
      currency = s;
    }
    let from = was ? was.from_day : null;
    if (body.from !== undefined) {
      if (body.from === null || body.from === '') from = null;
      else if (typeof body.from === 'string' && DAY.test(body.from) && !Number.isNaN(Date.parse(body.from + 'T12:00:00Z'))) from = body.from;
      else throw invalidInput('from', 'from is a day, "YYYY-MM-DD", or empty for every game.');
    }
    await d
      .prepare(
        `INSERT INTO gambling_settings (space_id, count_balls, ball_cents, win_prices, currency, from_day, updated_by, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(space_id) DO UPDATE SET count_balls = ?2, ball_cents = ?3, win_prices = ?4, currency = ?5, from_day = ?6,
           updated_by = ?7, updated_at = ?8`,
      )
      .bind(a.space.id, countBalls ? 1 : 0, ball, winPrices, currency, from, a.user.id, now(c))
      .run();
    return c.json({ settings: settingsJson({ count_balls: countBalls ? 1 : 0, ball_cents: ball, win_prices: winPrices, currency, from_day: from }) });
  });

  app.post('/spaces/:spaceId/gambling/players', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'write');
    const body = await t.input(c, ['playerId', 'on']);
    if (!isId(body.playerId)) throw invalidInput('playerId', 'Not a player id.');
    const on = optionalBool(body, 'on');
    if (on === null) throw invalidInput('on', 'on must be true or false.');
    const d = db(c);
    const player = (await currentIds(d, [body.playerId])).get(body.playerId);
    if (!player || !(await onRoster(d, a.space.id, player))) throw notFound('player');
    if (on) {
      await d
        .prepare('INSERT OR IGNORE INTO gambling_players (space_id, player_id, added_by, added_at) VALUES (?1, ?2, ?3, ?4)')
        .bind(a.space.id, player, a.user.id, now(c))
        .run();
    } else {
      // (every row that is this player now - one put there before a merge too)
      const rows = (await d.prepare('SELECT player_id FROM gambling_players WHERE space_id = ?1').bind(a.space.id).all<{ player_id: string }>()).results;
      const ids = await currentIds(d, rows.map((r) => r.player_id));
      const gone = rows.map((r) => r.player_id).filter((id) => ids.get(id) === player || id === player);
      if (gone.length) {
        await d
          .prepare('DELETE FROM gambling_players WHERE space_id = ?1 AND player_id IN (SELECT j.value FROM json_each(?2) AS j)')
          .bind(a.space.id, JSON.stringify(gone))
          .run();
      }
    }
    return c.json({ playerId: player, on });
  });

  app.post('/spaces/:spaceId/gambling/games/:gameId', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'write');
    const body = await t.input(c, ['ballsLeft', 'excluded']);
    const id = param(c, 'gameId');
    const d = db(c);
    const game = isId(id) ? await d.prepare('SELECT id FROM games WHERE space_id = ?1 AND id = ?2 AND voided_at IS NULL').bind(a.space.id, id).first<{ id: string }>() : null;
    if (!game) throw notFound('game');
    if (body.ballsLeft === undefined && body.excluded === undefined) throw invalidInput('ballsLeft', 'Send ballsLeft, excluded, or both.');
    const was = await d
      .prepare('SELECT balls_left, excluded FROM gambling_games WHERE space_id = ?1 AND game_id = ?2')
      .bind(a.space.id, game.id)
      .first<{ balls_left: number | null; excluded: number }>();
    const balls = body.ballsLeft === undefined ? (was?.balls_left ?? null) : optionalInt(body, 'ballsLeft', 0, 15);
    const excluded = body.excluded === undefined ? was?.excluded === 1 : optionalBool(body, 'excluded') === true;
    if (balls === null && !excluded) {
      await d.prepare('DELETE FROM gambling_games WHERE space_id = ?1 AND game_id = ?2').bind(a.space.id, game.id).run();
    } else {
      await d
        .prepare(
          `INSERT INTO gambling_games (space_id, game_id, balls_left, excluded, updated_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
           ON CONFLICT(space_id, game_id) DO UPDATE SET balls_left = ?3, excluded = ?4, updated_by = ?5, updated_at = ?6`,
        )
        .bind(a.space.id, game.id, balls, excluded ? 1 : 0, a.user.id, now(c))
        .run();
    }
    return c.json({ gameId: game.id, ballsLeft: balls, excluded });
  });

  app.post('/spaces/:spaceId/gambling/payments', async (c) => {
    const who = await t.signedIn(c);
    await h.limit(c, ['clubGameIp', h.ipSubject(c)], ['clubGameUser', who.user.id]);
    const a = await t.access(c, who);
    t.need(a, 'read');
    const body = await t.input(c, ['from', 'to', 'amount', 'all']);
    if (!isId(body.from)) throw invalidInput('from', 'Not a player id.');
    if (!isId(body.to)) throw invalidInput('to', 'Not a player id.');
    const amount = money(body, 'amount', false);
    if (amount === null) throw invalidInput('amount', 'How much was paid.');
    const all = optionalBool(body, 'all') === true;
    const d = db(c);
    const ids = await currentIds(d, [body.from, body.to]);
    const from = ids.get(body.from), to = ids.get(body.to);
    if (!from || !to || !(await onRoster(d, a.space.id, from)) || !(await onRoster(d, a.space.id, to))) throw notFound('player');
    if (from === to) throw invalidInput('to', 'A payment is between two players.');
    if (!(await mayPay(c, a, from, to))) throw forbidden('Only a manager of this Club, or one of the two players, can record this payment.');
    const pid = newId();
    const at = now(c);
    await d
      .prepare(
        `INSERT INTO gambling_payments (id, space_id, from_player, to_player, amount_cents, all_of_it, paid_at, recorded_by)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
      )
      .bind(pid, a.space.id, from, to, amount, all ? 1 : 0, at, a.user.id)
      .run();
    return c.json({ payment: { id: pid, from, to, amount: amount / 100, all, paidAt: at, mine: true } }, 201);
  });

  app.post('/spaces/:spaceId/gambling/payments/:paymentId/remove', async (c) => {
    const who = await t.signedIn(c);
    await t.manageLimits(c, who);
    const a = await t.access(c, who);
    t.need(a, 'read');
    await t.input(c, []);
    const id = param(c, 'paymentId');
    const d = db(c);
    const p = isId(id)
      ? await d
          .prepare('SELECT id, from_player, to_player FROM gambling_payments WHERE space_id = ?1 AND id = ?2 AND removed_at IS NULL')
          .bind(a.space.id, id)
          .first<{ id: string; from_player: string; to_player: string }>()
      : null;
    if (!p) throw notFound('payment');
    const ids = await currentIds(d, [p.from_player, p.to_player]);
    if (!(await mayPay(c, a, ids.get(p.from_player) ?? p.from_player, ids.get(p.to_player) ?? p.to_player))) {
      throw forbidden('Only a manager of this Club, or one of the two players, can take this payment back.');
    }
    const r = await d
      .prepare('UPDATE gambling_payments SET removed_at = ?3, removed_by = ?4 WHERE space_id = ?1 AND id = ?2 AND removed_at IS NULL')
      .bind(a.space.id, p.id, now(c), a.user.id)
      .run();
    if (!r.meta.changes) throw new ApiError(409, 'conflict', 'This payment was just taken back.');
    return c.json({ removed: p.id });
  });

  // GET /gambling/clubs - super managers: every live Club with money games (someone marked, or a payment)
  app.get('/gambling/clubs', async (c) => {
    const who = await t.superManager(c);
    await t.readLimits(c, who);
    const { results } = await db(c)
      .prepare(
        `SELECT s.id, s.name FROM spaces s
         WHERE s.deleted_at IS NULL
           AND (EXISTS (SELECT 1 FROM gambling_players gp WHERE gp.space_id = s.id)
                OR EXISTS (SELECT 1 FROM gambling_payments pm WHERE pm.space_id = s.id AND pm.removed_at IS NULL))
         ORDER BY s.name COLLATE NOCASE, s.id LIMIT ?1`,
      )
      .bind(MAX_GAMBLING_CLUBS)
      .all<{ id: string; name: string }>();
    return c.json({ clubs: results.map((r) => ({ id: r.id, name: r.name })) });
  });
}
