import type { FastifyReply } from 'fastify';

export interface RateLimiter {
  /** Consume one hit for `key`. Returns null when allowed, or seconds to wait. */
  consume(key: string): number | null;
}

/**
 * Fixed-window, in-memory limiter. Good enough for a single API process, which
 * is how this app is deployed; the windows reset on restart.
 */
export function createRateLimiter(options: { windowMs: number; max: number }): RateLimiter {
  const windows = new Map<string, { count: number; resetAt: number }>();

  return {
    consume(key) {
      const now = Date.now();
      if (windows.size > 10_000) {
        for (const [k, w] of windows) if (w.resetAt <= now) windows.delete(k);
      }

      const current = windows.get(key);
      if (!current || current.resetAt <= now) {
        windows.set(key, { count: 1, resetAt: now + options.windowMs });
        return null;
      }
      if (current.count < options.max) {
        current.count += 1;
        return null;
      }
      return Math.ceil((current.resetAt - now) / 1000);
    },
  };
}

/** Send a 429 and return true when the limiter rejects the request. */
export function rejectIfLimited(
  limiter: RateLimiter,
  key: string,
  reply: FastifyReply,
): boolean {
  const retryAfter = limiter.consume(key);
  if (retryAfter === null) return false;
  reply
    .code(429)
    .header('Retry-After', String(retryAfter))
    .send({ error: 'rate_limited', message: `Too many requests; try again in ${retryAfter}s.` });
  return true;
}
