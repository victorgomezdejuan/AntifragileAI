/**
 * Global daily cap over the object's SQLite storage: one total of provider calls per UTC day, with no
 * token, IP or endpoint. `reserve` has no `await` and counts in a single statement, so it is atomic
 * inside the object. Nothing is refunded.
 */
import type { DailyCap } from '../dailyCap';

import type { SqlStorage } from './platform';

export const DAY_MS = 24 * 60 * 60 * 1000;

export interface SqlDailyCapOptions {
  sql: SqlStorage;
  /** Maximum provider calls per UTC day; `0` denies all of them. */
  cap: number;
  /** Current epoch ms. */
  now: () => number;
}

export function createDailyUsageTable(sql: SqlStorage): void {
  sql.exec('CREATE TABLE IF NOT EXISTS daily_usage (day INTEGER PRIMARY KEY, count INTEGER NOT NULL)');
}

export function createSqlDailyCap({ sql, cap, now }: SqlDailyCapOptions): DailyCap {
  return {
    reserve() {
      const current = now();
      const day = Math.floor(current / DAY_MS);
      sql.exec('DELETE FROM daily_usage WHERE day < ?', day);
      // A row comes back only if the call was counted.
      const counted =
        cap > 0 &&
        sql
          .exec(
            `INSERT INTO daily_usage (day, count) VALUES (?, 1)
             ON CONFLICT(day) DO UPDATE SET count = count + 1 WHERE count < ? RETURNING count`,
            day,
            cap,
          )
          .toArray().length > 0;
      if (counted) return { allowed: true };
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(((day + 1) * DAY_MS - current) / 1000)) };
    },
  };
}
