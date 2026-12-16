import type { SqlDatabase } from './types';

export const DATABASE_NAME = 'antifragile.db';

/**
 * Per-connection configuration. Both adapters call it when opening.
 * `foreign_keys` is off by default in SQLite and is per connection.
 */
export async function configureConnection(db: SqlDatabase, options: { wal: boolean }): Promise<void> {
  await db.exec('PRAGMA foreign_keys = ON;');
  if (options.wal) {
    await db.exec('PRAGMA journal_mode = WAL;');
  }
}
