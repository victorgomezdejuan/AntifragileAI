/**
 * Single gateway to SQL. Repositories and migrations depend only on this interface;
 * the device adapter (`expoSqliteDatabase.ts`) and the test adapter
 * (`testing/nodeSqliteDatabase.ts`) implement it.
 */
export type SqlValue = string | number | null;

export interface RunResult {
  changes: number;
  lastInsertRowId: number;
}

export interface SqlDatabase {
  /** Executes one or more statements without parameters. */
  exec(sql: string): Promise<void>;
  run(sql: string, params?: readonly SqlValue[]): Promise<RunResult>;
  // Multi-line signatures: the UI-literal guard works per line and mistakes `>(...)<` for JSX.
  getFirst<T>(
    sql: string,
    params?: readonly SqlValue[],
  ): Promise<T | null>;
  getAll<T>(
    sql: string,
    params?: readonly SqlValue[],
  ): Promise<T[]>;
  close(): Promise<void>;
}
