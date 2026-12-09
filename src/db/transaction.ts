import type { SqlDatabase } from './types';

// Cola por conexión (D9 de `commit-canica-decision`): la última transacción encolada. SQLite no
// admite dos `BEGIN` a la vez en la misma conexión; la cola las serializa.
const queues = new WeakMap<SqlDatabase, Promise<unknown>>();

// Firmas en varias líneas: la guarda de literales de UI es por línea y confunde `>(...)<` con JSX.

/**
 * Ejecuta `fn` dentro de una transacción: COMMIT si termina, ROLLBACK y relanza si falla.
 * Las transacciones sobre la misma conexión se serializan (cola por conexión): una empieza cuando
 * la anterior ha terminado, con éxito o con error (un fallo no bloquea la cola).
 * **No se anidan**: llamar a `withTransaction` dentro de `fn` sobre la misma conexión esperaría a
 * la transacción exterior, que a su vez espera a `fn` (bloqueo).
 */
export function withTransaction<T>(
  db: SqlDatabase,
  fn: () => Promise<T>,
): Promise<T> {
  const previous = queues.get(db) ?? Promise.resolve();
  const run = previous.then(() => runTransaction(db, fn));
  // La cola guarda una promesa que nunca rechaza para que el siguiente siempre se ejecute.
  queues.set(
    db,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

async function runTransaction<T>(
  db: SqlDatabase,
  fn: () => Promise<T>,
): Promise<T> {
  await db.exec('BEGIN IMMEDIATE');
  try {
    const result = await fn();
    await db.exec('COMMIT');
    return result;
  } catch (error) {
    await db.exec('ROLLBACK');
    throw error;
  }
}
