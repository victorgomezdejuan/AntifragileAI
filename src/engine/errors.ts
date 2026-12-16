/**
 * Heuristic Engine input errors. The message never includes user content.
 */

export type EngineInputErrorCode =
  | 'facts_not_confirmed'
  | 'no_options'
  | 'duplicate_option'
  | 'invalid_fact_value';

export class EngineInputError extends Error {
  readonly code: EngineInputErrorCode;

  /** `field` is the name of the affected field (never its value). */
  constructor(code: EngineInputErrorCode, field?: string) {
    super(field ? `${code}: ${field}` : code);
    this.name = 'EngineInputError';
    this.code = code;
  }
}
