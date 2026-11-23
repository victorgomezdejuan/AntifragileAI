/**
 * Errores de entrada del Motor Heurístico. El mensaje nunca incluye contenido del usuario.
 */

export type EngineInputErrorCode =
  | 'facts_not_confirmed'
  | 'no_options'
  | 'duplicate_option'
  | 'invalid_fact_value';

export class EngineInputError extends Error {
  readonly code: EngineInputErrorCode;

  /** `field` es el nombre del campo afectado (nunca su valor). */
  constructor(code: EngineInputErrorCode, field?: string) {
    super(field ? `${code}: ${field}` : code);
    this.name = 'EngineInputError';
    this.code = code;
  }
}
