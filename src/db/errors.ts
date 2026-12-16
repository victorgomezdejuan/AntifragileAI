/** The database has a schema version higher than the latest known migration (old app). */
export class DatabaseVersionError extends Error {
  constructor(
    readonly found: number,
    readonly latest: number,
  ) {
    super(`database schema version ${found} is newer than the latest known version ${latest}`);
    this.name = 'DatabaseVersionError';
  }
}

/** The database was requested before `initDatabase()` finished. */
export class DatabaseNotReadyError extends Error {
  constructor() {
    super('database not initialised: await initDatabase() first');
    this.name = 'DatabaseNotReadyError';
  }
}

/** The migration list is not contiguous from 1. */
export class MigrationListError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationListError';
  }
}
