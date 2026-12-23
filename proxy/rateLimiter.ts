/**
 * Fixed-window rate limiting: contract, limits and the in-memory version (per process: tests and
 * default). The deployment uses the shared store in `worker/sqlRateLimiter.ts`. The time is injected (`now`): the
 * proxy does not read the clock directly. The keys (token, IP) only live in memory for the
 * duration of the window and are never logged.
 */
export type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export interface RateLimiter {
  hit(key: string): RateLimitDecision;
}

export interface FixedWindowOptions {
  limit: number;
  windowMs: number;
  /** Current epoch ms. */
  now: () => number;
}

export const HOUR_MS = 60 * 60 * 1000;
/** Default limits: per installation token and per IP, and tokens issued per IP. */
export const DEFAULT_TOKEN_LIMIT = 10;
export const DEFAULT_IP_LIMIT = 30;
export const DEFAULT_ISSUANCE_LIMIT = 10;

// Above this number of keys, expired windows are purged.
const SWEEP_THRESHOLD = 10_000;

export function createFixedWindowRateLimiter({ limit, windowMs, now }: FixedWindowOptions): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>();

  const sweep = (current: number) => {
    for (const [key, window] of windows) {
      if (current - window.start >= windowMs) windows.delete(key);
    }
  };

  return {
    hit(key) {
      const current = now();
      if (windows.size > SWEEP_THRESHOLD) sweep(current);
      const window = windows.get(key);
      if (!window || current - window.start >= windowMs) {
        windows.set(key, { start: current, count: 1 });
        return { allowed: true };
      }
      if (window.count >= limit) {
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((window.start + windowMs - current) / 1000)) };
      }
      window.count += 1;
      return { allowed: true };
    },
  };
}
