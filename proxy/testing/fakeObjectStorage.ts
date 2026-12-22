/**
 * Double of the object's storage (Jest only) over an in-memory `node:sqlite` database: the limiter
 * runs its real SQL. Two objects over the same storage behave like two instances of the proxy.
 */
import { DatabaseSync } from 'node:sqlite';

import type { ObjectStorage, SqlBinding } from '../worker/platform';

export interface FakeObjectStorage extends ObjectStorage {
  /** Last alarm set, or `null`. */
  alarmAt: number | null;
  /** Every row of every table, serialized: whatever the proxy has stored. */
  dump(): string;
  rowCount(): number;
}

export function createFakeObjectStorage(): FakeObjectStorage {
  const db = new DatabaseSync(':memory:');
  const all = (query: string, ...bindings: SqlBinding[]) =>
    db
      .prepare(query)
      .all(...bindings)
      .map((row) => ({ ...row }) as Record<string, unknown>);
  const tables = () => all("SELECT name FROM sqlite_master WHERE type = 'table'").map((row) => String(row.name));
  const storage: FakeObjectStorage = {
    alarmAt: null,
    sql: {
      exec: (query, ...bindings) => {
        const rows = all(query, ...bindings);
        return { toArray: () => rows };
      },
    },
    setAlarm: async (epochMs) => {
      storage.alarmAt = epochMs;
    },
    dump: () => JSON.stringify(tables().map((name) => [name, all(`SELECT * FROM ${name}`)])),
    rowCount: () => tables().reduce((total, name) => total + all(`SELECT * FROM ${name}`).length, 0),
  };
  return storage;
}
