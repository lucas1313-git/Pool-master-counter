// Cloudflare Workers entry: the accounts API over the D1 binding `DB`.
// Planned route: poolmastercounter.com/api/account/* (same origin as the pages). See wrangler.jsonc.
import { createAccountsApp, type Deps } from './app.ts';
import { loadConfig, turnstileHostnames } from './config.ts';
import type { SqlDatabase } from './db.ts';
import { OutboxSender, selectEmailSender, type CloudflareEmailBinding } from './email.ts';
import { createPasswordHasher } from './password.ts';
import { noticeClubFlags } from './club-flags.ts';
import { settleRatings } from './club-ratings.ts';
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
  // Daily housekeeping (cron in wrangler.jsonc): expired sessions, old tokens, stale counters; then the
  // spaces' - deleted spaces purged after 30 days, old deletions forgotten, old requests and invitations,
  // expired staged imports and hand-overs; then any rating moves still to work out (src/club-ratings.ts: a long
  // replay an import left for later carries on here); then the 🔤 name skeletons still missing (src/name-lookalikes.ts);
  // then the 🚩 flags written down and, when one is new, the super managers' daily email (src/club-flags.ts - 2026-12-09,
  // the signed-in night test).
  scheduled(_event: unknown, env: WorkerEnv, ctx: ExecutionContextLike): void {
    const now = Date.now();
    const deps = sharedDeps(env);
    ctx.waitUntil(
      cleanup(env.DB, now)
        .then(() => cleanupSpaces(env.DB, now))
        .then(() => settleRatings(env.DB, now))
        .then(() => fillNameSkeletons(env.DB))
        .then(() => noticeClubFlags(env.DB, deps.config, deps.email, now)),
    );
  },
};
