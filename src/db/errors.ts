/** La base tiene una versión de esquema mayor que la última migración conocida (app antigua). */
export class DatabaseVersionError extends Error {
  constructor(
    readonly found: number,
    readonly latest: number,
  ) {
    super(`database schema version ${found} is newer than the latest known version ${latest}`);
    this.name = 'DatabaseVersionError';
  }
}

/** Se pidió la base antes de que `initDatabase()` terminara. */
export class DatabaseNotReadyError extends Error {
  constructor() {
    super('database not initialised: await initDatabase() first');
    this.name = 'DatabaseNotReadyError';
  }
}

/** La lista de migraciones no es contigua desde 1. */
export class MigrationListError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationListError';
  }
}
