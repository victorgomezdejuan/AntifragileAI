// Único archivo que importa `expo-sqlite` (ver CONSTRAINTS.md). En Jest se sustituye por el
// adaptador `node:sqlite` desde `jest.setup.ts`.
import { openDatabaseAsync } from 'expo-sqlite';

import { configureConnection, DATABASE_NAME } from './connection';
import type { SqlDatabase, SqlValue } from './types';

export async function openExpoSqliteDatabase(name: string = DATABASE_NAME): Promise<SqlDatabase> {
  const raw = await openDatabaseAsync(name);
  const params = (values?: readonly SqlValue[]) => (values ?? []) as SqlValue[];
  const db: SqlDatabase = {
    exec: (sql) => raw.execAsync(sql),
    run: async (sql, values) => {
      const result = await raw.runAsync(sql, params(values));
      return { changes: result.changes, lastInsertRowId: result.lastInsertRowId };
    },
    getFirst: <T>(sql: string, values?: readonly SqlValue[]) => raw.getFirstAsync<T>(sql, params(values)),
    getAll: <T>(sql: string, values?: readonly SqlValue[]) => raw.getAllAsync<T>(sql, params(values)),
    close: () => raw.closeAsync(),
  };
  await configureConnection(db, { wal: true });
  return db;
}
