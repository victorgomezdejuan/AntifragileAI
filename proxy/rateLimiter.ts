/**
 * Rate limiting de ventana fija en memoria (por instancia del proxy). La hora llega inyectada
 * (`now`): el proxy no lee el reloj directamente. Las claves (token, IP) solo viven en memoria
 * durante la ventana y nunca se registran.
 */
export type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export interface RateLimiter {
  hit(key: string): RateLimitDecision;
}

export interface FixedWindowOptions {
  limit: number;
  windowMs: number;
  /** Epoch ms actual. */
  now: () => number;
}

export const HOUR_MS = 60 * 60 * 1000;
/** Límites por defecto: por token de instalación y por IP. */
export const DEFAULT_TOKEN_LIMIT = 10;
export const DEFAULT_IP_LIMIT = 30;

// Por encima de este número de claves se purgan las ventanas caducadas.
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
