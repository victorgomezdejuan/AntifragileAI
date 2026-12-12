import { DatabaseNotReadyError } from './errors';
import { DATABASE_NAME } from './connection';
import { deleteExpoSqliteDatabase, openExpoSqliteDatabase } from './expoSqliteDatabase';
import { runMigrations } from './migrations';
import type { SqlDatabase } from './types';

export { DATABASE_NAME } from './connection';
export { DatabaseNotReadyError, DatabaseVersionError, MigrationListError } from './errors';
export { MIGRATIONS, runMigrations } from './migrations';
export { withTransaction } from './transaction';
export type { RunResult, SqlDatabase, SqlValue } from './types';
export * from './records';
export { createDilemmaRepository } from './dilemmaRepository';
export { createOptionRepository } from './optionRepository';
export { createOptionFactsRepository } from './optionFactsRepository';
export { createDecisionRepository } from './decisionRepository';
export { createAssumptionRepository, type AssumptionStateChange } from './assumptionRepository';
export { createBlindReviewRepository } from './blindReviewRepository';
export { createCheckinRepository, type CheckinRepository } from './checkinRepository';
export { createReevaluationRepository, type ReevaluationRepository } from './reevaluationRepository';
export {
  createExplanationRepository,
  type EvaluationExplanationRecord,
  type ExplanationLanguageCode,
  type ExplanationRepository,
  type ExplanationState,
} from './explanationRepository';

let database: SqlDatabase | null = null;
let initPromise: Promise<SqlDatabase> | null = null;

/**
 * Abre `antifragile.db`, configura la conexión y aplica las migraciones pendientes, una sola vez
 * (memoizada). La llama `app/_layout.tsx` antes de ocultar el splash. Si falla, la siguiente
 * llamada vuelve a intentarlo (hoy la app no reintenta: muestra `StartupErrorScreen`).
 */
export function initDatabase(): Promise<SqlDatabase> {
  initPromise ??= (async () => {
    const db = await openExpoSqliteDatabase();
    try {
      const { from, to } = await runMigrations(db);
      if (__DEV__) {
        // Solo versiones de esquema: nunca contenido.
        console.info(`[db] schema v${from} -> v${to}`);
      }
      database = db;
      return db;
    } catch (error) {
      await db.close().catch(() => undefined);
      throw error;
    }
  })().catch((error: unknown) => {
    initPromise = null;
    throw error;
  });
  return initPromise;
}

/** La base ya inicializada. Lanza `DatabaseNotReadyError` si `initDatabase()` no ha terminado. */
export function getDatabase(): SqlDatabase {
  if (!database) {
    throw new DatabaseNotReadyError();
  }
  return database;
}

/**
 * Borra `antifragile.db` entera (`delete-all-data`, D1) y devuelve una base nueva, vacía y migrada.
 * Se borra el fichero, no las filas: `DELETE` chocaría con los triggers de sellado y dejaría restos
 * en páginas libres y en el WAL. Orden: checkpoint (best effort), olvidar la conexión memoizada
 * (nadie usa la cerrada), cerrar, borrar el fichero y volver a `initDatabase()`. Si cerrar o borrar
 * falla, intenta reabrir para que la app siga funcionando y relanza el error original.
 */
export async function wipeDatabase(): Promise<SqlDatabase> {
  const current = initPromise ? await initPromise.catch(() => null) : database;
  try {
    if (current) {
      await current.exec('PRAGMA wal_checkpoint(TRUNCATE);').catch(() => undefined);
      database = null;
      initPromise = null;
      await current.close();
    }
    await deleteExpoSqliteDatabase(DATABASE_NAME);
  } catch (error) {
    database = null;
    initPromise = null;
    await initDatabase().catch(() => undefined);
    throw error;
  }
  return initDatabase();
}

/** Solo tests: olvida la conexión memoizada (no la cierra). */
export function resetDatabaseForTests(): void {
  database = null;
  initPromise = null;
}
