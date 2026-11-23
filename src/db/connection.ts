import type { SqlDatabase } from './types';

export const DATABASE_NAME = 'antifragile.db';

/**
 * Configuración por conexión. La llaman ambos adaptadores al abrir.
 * `foreign_keys` está desactivado por defecto en SQLite y es por conexión.
 */
export async function configureConnection(db: SqlDatabase, options: { wal: boolean }): Promise<void> {
  await db.exec('PRAGMA foreign_keys = ON;');
  if (options.wal) {
    await db.exec('PRAGMA journal_mode = WAL;');
  }
}
