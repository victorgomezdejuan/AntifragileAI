/// <reference types="node" />
// Test adapter on top of `node:sqlite` (Node >= 22.13). Jest only: never imported
// from app code (Metro cannot resolve `node:sqlite`).
import { DatabaseSync } from 'node:sqlite';

import { configureConnection } from '../connection';
import type { RunResult, SqlDatabase, SqlValue } from '../types';

const params = (values?: readonly SqlValue[]) => (values ?? []) as SqlValue[];

// `node:sqlite` returns rows with a null prototype: they are copied into plain objects.
const plain = <T>(row: unknown): T => ({ ...(row as object) }) as T;

export async function createNodeSqliteDatabase(path = ':memory:'): Promise<SqlDatabase> {
  const raw = new DatabaseSync(path);
  const db: SqlDatabase = {
    exec: async (sql) => {
      raw.exec(sql);
    },
    run: async (sql, values): Promise<RunResult> => {
      const result = raw.prepare(sql).run(...params(values));
      return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowid) };
    },
    getFirst: async <T>(sql: string, values?: readonly SqlValue[]) => {
      const row = raw.prepare(sql).get(...params(values));
      return row == null ? null : plain<T>(row);
    },
    getAll: async <T>(sql: string, values?: readonly SqlValue[]) =>
      raw
        .prepare(sql)
        .all(...params(values))
        .map((row) => plain<T>(row)),
    close: async () => {
      raw.close();
    },
  };
  await configureConnection(db, { wal: false });
  return db;
}
