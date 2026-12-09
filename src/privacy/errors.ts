/** Paso de `deleteAllData` que falló. */
export type DeleteAllDataStep = 'database' | 'notifications' | 'storage';

/**
 * Fallo del borrado de todos los datos. Lleva solo el paso: nunca contenido del usuario ni el
 * mensaje del error original (podría incluir rutas o datos).
 */
export class DeleteAllDataError extends Error {
  readonly code = 'delete_failed';
  readonly step: DeleteAllDataStep;

  constructor(step: DeleteAllDataStep) {
    super(`delete_failed: ${step}`);
    this.name = 'DeleteAllDataError';
    this.step = step;
  }
}
