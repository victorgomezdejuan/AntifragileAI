import type { SqlDatabase } from './types';

/**
 * Ejecuta `fn` dentro de una transacción: COMMIT si termina, ROLLBACK y relanza si falla.
 * Sin guarda de concurrencia: dos transacciones simultáneas sobre la misma conexión fallarían
 * en `BEGIN` (riesgo registrado en PROGRESS.md).
 */
export async function withTransaction<T>(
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
