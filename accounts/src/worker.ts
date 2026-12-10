// Cloudflare Workers entry: the accounts API over the D1 binding `DB`.
// Planned route: poolmastercounter.com/api/account/* (same origin as the pages). See wrangler.jsonc.
import { createAccountsApp, type Deps } from './app.ts';
import { loadConfig, turnstileHostnames } from './config.ts';
import type { SqlDatabase } from './db.ts';
import { OutboxSender, selectEmailSender, type CloudflareEmailBinding } from './email.ts';
import { createPasswordHasher } from './password.ts';
import { noticeClubFlags } from './club-flags.ts';
import { settleRatings } from './club-ratings.ts';
import { nightSweep } from './nights.ts';
import { fillNameSkeletons } from './name-lookalikes.ts';
import { cleanupSpaces } from './space-store.ts';
import { cleanup } from './store.ts';
import { createTurnstileVerifier, SITEVERIFY_TIMEOUT_MS } from './turnstile.ts';

export interface WorkerEnv {
  DB: SqlDatabase;
  /** Cloudflare Email Sending binding ("send_email" in wrangler.jsonc). */
  EMAIL?: CloudflareEmailBinding;
  [name: string]: unknown;
}

interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

type Shared = Omit<Deps, 'clientIp' | 'defer'>;

/** The daily cron's schedule (wrangler.jsonc "triggers.crons"[0]); the other one, hourly, closes the nights. */
const DAILY_CRON = '17 3 * * *';

// Built once per isolate (the env object stays the same between requests); the dev outbox lives as
// long as the isolate, which is enough for `wrangler dev`.
let shared: { env: WorkerEnv; deps: Shared } | null = null;

function sharedDeps(env: WorkerEnv): Shared {
  if (shared?.env === env) return shared.deps;
  const config = loadConfig(env, { dev: false });
  const devOutbox = config.dev ? new OutboxSender() : undefined;
  const email = selectEmailSender(env, config, env.EMAIL ?? null, devOutbox);
  const deps: Shared = {
    db: env.DB,
    config,
    email,
    hasher: createPasswordHasher({ pepper: config.passwordPepper }),
    turnstile: config.turnstileSecret ? createTurnstileVerifier(config.turnstileSecret, fetch, SITEVERIFY_TIMEOUT_MS, turnstileHostnames(config)) : null,
    now: Date.now,
    devOutbox: devOutbox && email === devOutbox ? devOutbox : null,
  };
  shared = { env, deps };
  return deps;
}

const app = createAccountsApp((c) => {
  const env = c.env as WorkerEnv;
  const ctx = c.executionCtx as ExecutionContextLike;
  return {
    ...sharedDeps(env),
    clientIp: c.req.header('cf-connecting-ip') ?? null,
    defer: (task) => ctx.waitUntil(task),
  };
});

export default {
  fetch(request: Request, env: WorkerEnv, ctx: ExecutionContextLike): Response | Promise<Response> {
    return app.fetch(request, env, ctx as never);
  },
  // Daily housekeeping (DAILY_CRON in wrangler.jsonc): expired sessions, old tokens, stale counters; then the
  // spaces' - deleted spaces purged after 30 days, old deletions forgotten, old requests and invitations,
  // expired staged imports and hand-overs; then any rating moves still to work out (src/club-ratings.ts: a long
  // replay an import left for later carries on here); then the 🔤 name skeletons still missing (src/name-lookalikes.ts);
  // then the 🚩 flags written down and, when one is new, the super managers' daily email (src/club-flags.ts - 2026-12-09,
  // the signed-in night test). Every hour (the other cron) and after the daily work: 🌙 the nights whose pool day is over
  // closed at their 5 a.m., in their own time zone, their players' "Your night at" emails and the daily digests of
  // changes to their records (src/nights.ts - 2026-12-09, the end of the evening: once a day, a night in Toronto would
  // have closed 17 hours after its 5 a.m.).
  scheduled(event: { cron?: string } | undefined, env: WorkerEnv, ctx: ExecutionContextLike): void {
    const now = Date.now();
    const deps = sharedDeps(env);
    const nights = () => nightSweep(env.DB, deps.config, deps.email, now);
    if (event?.cron !== undefined && event.cron !== DAILY_CRON) {
      ctx.waitUntil(nights());
      return;
    }
    ctx.waitUntil(
      cleanup(env.DB, now)
        .then(() => cleanupSpaces(env.DB, now))
        .then(() => settleRatings(env.DB, now))
        .then(() => fillNameSkeletons(env.DB))
        .then(() => noticeClubFlags(env.DB, deps.config, deps.email, now))
        .then(nights),
    );
  },
};
