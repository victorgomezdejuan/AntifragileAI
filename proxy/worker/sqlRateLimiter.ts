/**
 * Fixed-window rate limiting over the object's SQLite storage, shared by every Worker instance.
 * Same semantics as `createFixedWindowRateLimiter`. It stores only the scope, the HMAC of the key,
 * the window start and the count. `hit` has no `await`, so it is atomic inside the object.
 *
 * Every limiter on the same store must use the same `windowMs`: any hit purges the expired rows of
 * all scopes, so traffic on one endpoint also cleans up the other.
 */
import type { RateLimiter } from '../rateLimiter';

import type { KeyHasher } from './keyHash';
import type { SqlStorage } from './platform';

export interface SqlRateLimiterOptions {
  sql: SqlStorage;
  /** Separates the counters of each endpoint and kind of key. */
  scope: string;
  hashKey: KeyHasher;
  limit: number;
  windowMs: number;
  /** Current epoch ms. */
  now: () => number;
  /** Called with the end of the window (epoch ms) when a new one is opened. */
  onWindowOpened: (windowEnd: number) => void;
}

export function createRateLimitTable(sql: SqlStorage): void {
  sql.exec(
    `CREATE TABLE IF NOT EXISTS rate_limit (
      scope TEXT NOT NULL,
      key_hash TEXT NOT NULL,
      window_start INTEGER NOT NULL,
      count INTEGER NOT NULL,
      PRIMARY KEY (scope, key_hash)
    )`,
  );
}

export function purgeExpired(sql: SqlStorage, windowMs: number, current: number): void {
  sql.exec('DELETE FROM rate_limit WHERE window_start <= ?', current - windowMs);
}

/** End of the newest live window, or `null` with no rows. */
export function lastWindowEnd(sql: SqlStorage, windowMs: number): number | null {
  const [row] = sql.exec('SELECT MAX(window_start) AS newest FROM rate_limit').toArray();
  return typeof row?.newest === 'number' ? row.newest + windowMs : null;
}

export function createSqlRateLimiter(options: SqlRateLimiterOptions): RateLimiter {
  const { sql, scope, hashKey, limit, windowMs, now, onWindowOpened } = options;
  return {
    hit(key) {
      const current = now();
      const keyHash = hashKey(scope, key);
      purgeExpired(sql, windowMs, current);
      const [row] = sql
        .exec('SELECT window_start, count FROM rate_limit WHERE scope = ? AND key_hash = ?', scope, keyHash)
        .toArray();
      if (!row) {
        sql.exec(
          'INSERT INTO rate_limit (scope, key_hash, window_start, count) VALUES (?, ?, ?, 1)',
          scope,
          keyHash,
          current,
        );
        onWindowOpened(current + windowMs);
        return { allowed: true };
      }
      if (Number(row.count) >= limit) {
        const remainingMs = Number(row.window_start) + windowMs - current;
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)) };
      }
      sql.exec('UPDATE rate_limit SET count = count + 1 WHERE scope = ? AND key_hash = ?', scope, keyHash);
      return { allowed: true };
    },
  };
}
