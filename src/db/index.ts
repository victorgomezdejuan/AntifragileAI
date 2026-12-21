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
export { createBlindReviewRepository, type CalibrationSampleRow } from './blindReviewRepository';
export { createCheckinRepository, type CheckinRepository } from './checkinRepository';
export { createReevaluationRepository, type ReevaluationRepository } from './reevaluationRepository';
export { createLlmCrisisFlagRepository, type LlmCrisisFlagRepository } from './llmCrisisFlagRepository';
export {
  createProcessReflectionRepository,
  type ProcessReflectionRepository,
} from './processReflectionRepository';
export {
  countWithheldDecisions,
  EXCLUDED_TABLES,
  EXPORT_TABLES,
  readExportSnapshot,
  type ExportRow,
  type ExportSnapshot,
  type ExportTableName,
  type ExportTableSpec,
} from './exportRepository';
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
 * Opens `antifragile.db`, configures the connection and applies pending migrations, only once
 * (memoized). `app/_layout.tsx` calls it before hiding the splash. If it fails, the next call
 * tries again (today the app does not retry: it shows `StartupErrorScreen`).
 */
export function initDatabase(): Promise<SqlDatabase> {
  initPromise ??= (async () => {
    const db = await openExpoSqliteDatabase();
    try {
      const { from, to } = await runMigrations(db);
      if (__DEV__) {
        // Schema versions only: never content.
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

/** The already initialised database. Throws `DatabaseNotReadyError` if `initDatabase()` has not finished. */
export function getDatabase(): SqlDatabase {
  if (!database) {
    throw new DatabaseNotReadyError();
  }
  return database;
}

/**
 * Deletes the whole `antifragile.db` (`delete-all-data`, D1) and returns a new, empty, migrated database.
 * The file is deleted, not the rows: `DELETE` would clash with the sealing triggers and leave remnants
 * in free pages and in the WAL. Order: checkpoint (best effort), forget the memoized connection
 * (nobody uses the closed one), close, delete the file and call `initDatabase()` again. If closing or
 * deleting fails, it tries to reopen so the app keeps working and rethrows the original error.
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

/** Tests only: forgets the memoized connection (does not close it). */
export function resetDatabaseForTests(): void {
  database = null;
  initPromise = null;
}
