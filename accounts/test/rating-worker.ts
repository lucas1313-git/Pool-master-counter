// A Worker for test/workers-rating.ts only (test/rating-worker.jsonc - never deployed, no route): POST
// a list of rating events, get src/rating.ts's replay back. Bundled by wrangler's esbuild like the
// accounts Worker, so it proves js/lib/rating.js (plain-JS UMD, CommonJS to a bundler) goes into a
// Workers bundle and runs on workerd exactly as in Node.
import { rating, replayRatings, type RatingEvent } from '../src/rating.ts';

// (the fixture was made by the app before 🛡 a regular against a newcomer - 2026-12-08: replayed under the rules as they
// were)
rating.rules.newcomerFloor = 1;

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response('POST rating events', { status: 405 });
    const events = (await request.json()) as RatingEvent[];
    const result = replayRatings(events);
    return Response.json({ ratings: result.ratings, rated: Object.keys(result.rated), games: result.games.length, runtime: navigator.userAgent });
  },
};
