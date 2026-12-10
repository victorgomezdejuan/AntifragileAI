/** Origen de la Señal de crisis: patrones locales o flag del LLM de la sesión. */
export type CrisisSignalSource = 'local' | 'llm';

/**
 * Un Dilema con Señal de crisis no se evalúa (D1c, D8). El mensaje solo lleva el código y el
 * origen: nunca el texto ni el fragmento detectado.
 */
export class CrisisSignalError extends Error {
  readonly code = 'crisis_signal' as const;

  constructor(readonly source: CrisisSignalSource) {
    super(`crisis_signal (${source})`);
    this.name = 'CrisisSignalError';
  }
}
