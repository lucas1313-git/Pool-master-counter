// The shared rating rules on the real Workers runtime: `wrangler dev` (workerd) runs
// test/rating-worker.ts (test/rating-worker.jsonc) - src/rating.ts and js/lib/rating.js bundled by
// wrangler's esbuild, as the accounts Worker will have them - and replays the club's games of
// test/fixtures/rating-replay.json by player id: the ratings must be the ones js/app.js made (the
// same check as test/rating.test.ts in Node). No Cloudflare login, nothing deployed.
// Run with `npm run test:workers` (after the accounts smoke test), or alone: node test/workers-rating.ts
// (RATING_WORKER_PORT=<port> for another port than 4934 - the inspector on the next one).
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { differences, eventsById, fixture } from './rating-helpers.ts';

const ACCOUNTS_DIR = fileURLToPath(new URL('../', import.meta.url));
const PORT = Number(process.env.RATING_WORKER_PORT) || 4934; // this project's range is 4900-4949
const INSPECTOR_PORT = PORT + 1;
const BASE = `http://127.0.0.1:${PORT}`;
const WRANGLER = join(ACCOUNTS_DIR, 'node_modules', '.bin', 'wrangler');
const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', NO_COLOR: '1' };

let dev: ChildProcess | null = null;
let devLog = '';

async function waitForServer(): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (dev?.exitCode !== null) throw new Error(`wrangler dev exited early:\n${devLog}`);
    try {
      const r = await fetch(BASE);
      if (r.status === 405) return;
    } catch {
      // not up yet
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error(`wrangler dev did not start in 60 s:\n${devLog}`);
}

try {
  dev = spawn(
    WRANGLER,
    ['dev', '--config', 'test/rating-worker.jsonc', '--port', String(PORT), '--ip', '127.0.0.1', '--inspector-port', String(INSPECTOR_PORT), '--show-interactive-dev-session=false'],
    { cwd: ACCOUNTS_DIR, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  );
  dev.stdout?.on('data', (d: Buffer) => (devLog += d.toString()));
  dev.stderr?.on('data', (d: Buffer) => (devLog += d.toString()));
  await waitForServer();
  console.log(`  ok  wrangler dev is serving the rating test Worker on ${BASE}`);

  const started = performance.now();
  const r = await fetch(BASE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(eventsById(fixture.events)) });
  assert.equal(r.status, 200, await r.clone().text());
  const out = (await r.json()) as { ratings: Parameters<typeof differences>[0]; rated: string[]; games: number; runtime: string };
  assert.equal(out.runtime, 'Cloudflare-Workers');
  assert.deepEqual(differences(out.ratings), []);
  assert.deepEqual(out.rated, fixture.expected.rated);
  console.log(`  ok  on workerd (${out.runtime}): ${out.games} games and ${fixture.events.length - out.games} ratings set by hand replayed by player id = the ratings ${fixture.app} made (${Math.round(performance.now() - started)} ms)`);
  console.log('Workers rating test passed.');
} catch (err) {
  console.error('Workers rating test FAILED:', err);
  if (devLog) console.error('--- wrangler dev output ---\n' + devLog);
  process.exitCode = 1;
} finally {
  if (dev?.pid && dev.exitCode === null) {
    try {
      process.kill(-dev.pid, 'SIGTERM'); // the whole group: wrangler and workerd
    } catch {
      dev.kill('SIGTERM');
    }
  }
  await new Promise((done) => setTimeout(done, 500));
}
