// Cloudflare Turnstile, server side. Only used when TURNSTILE_SECRET is set.
// https://developers.cloudflare.com/turnstile/get-started/server-side-validation/

export type TurnstileVerifier = (token: string, ip: string | null) => Promise<boolean>;

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** How long to wait for siteverify before treating the check as failed. */
export const SITEVERIFY_TIMEOUT_MS = 10_000;

export function createTurnstileVerifier(
  secret: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs: number = SITEVERIFY_TIMEOUT_MS,
): TurnstileVerifier {
  return async (token, ip) => {
    // Turnstile tokens are at most 2048 characters.
    if (token.length === 0 || token.length > 2048) return false;
    const form = new FormData();
    form.append('secret', secret);
    form.append('response', token);
    if (ip) form.append('remoteip', ip);
    try {
      const response = await fetchFn(SITEVERIFY, { method: 'POST', body: form, signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) return false;
      const outcome = (await response.json()) as { success?: unknown };
      return outcome.success === true;
    } catch (err) {
      console.error('[accounts] Turnstile siteverify failed:', err instanceof Error ? err.message : 'unknown error');
      return false;
    }
  };
}
