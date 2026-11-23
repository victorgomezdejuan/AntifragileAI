/**
 * Puerta única al SQL. Los repositorios y las migraciones dependen solo de esta interfaz;
 * el adaptador de dispositivo (`expoSqliteDatabase.ts`) y el de tests
 * (`testing/nodeSqliteDatabase.ts`) la implementan.
 */
export type SqlValue = string | number | null;

export interface RunResult {
  changes: number;
  lastInsertRowId: number;
}

export interface SqlDatabase {
  /** Ejecuta una o varias sentencias sin parámetros. */
  exec(sql: string): Promise<void>;
  run(sql: string, params?: readonly SqlValue[]): Promise<RunResult>;
  // Firmas en varias líneas: la guarda de literales de UI es por línea y confunde `>(...)<` con JSX.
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
