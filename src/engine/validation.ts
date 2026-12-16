/**
 * Validation shared by the Heuristic Engine rules (internal use; not re-exported from
 * `index.ts`). The input may come from JSON, so it is checked at runtime.
 * Error messages name the field, never its value.
 */
import { EngineInputError } from './errors';

export function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value);
}

/**
 * Checks the Facts envelope: an object, confirmed by the user and with at least one Option.
 * Returns the Options as they are (without validating each one).
 */
export function validateEnvelope(facts: unknown): readonly unknown[] {
  if (facts === null || typeof facts !== 'object') {
    throw new EngineInputError('invalid_fact_value', 'facts');
  }
  const { confirmedByUser, options } = facts as Record<string, unknown>;
  if (confirmedByUser !== true) {
    throw new EngineInputError('facts_not_confirmed');
  }
  if (!Array.isArray(options) || options.length === 0) {
    throw new EngineInputError('no_options');
  }
  return options as readonly unknown[];
}

/** Base check of an Option: it is an object and `optionId` is an integer > 0. */
export function validateOptionBase(facts: unknown): Record<string, unknown> {
  if (facts === null || typeof facts !== 'object') {
    throw new EngineInputError('invalid_fact_value', 'option');
  }
  const record = facts as Record<string, unknown>;
  const { optionId } = record;
  if (typeof optionId !== 'number' || !Number.isInteger(optionId) || optionId <= 0) {
    throw new EngineInputError('invalid_fact_value', 'optionId');
  }
  return record;
}

/**
 * Detector of duplicate `optionId`s within a Dilemma. Each call to `createDuplicateGuard`
 * returns a new detector (no state shared between evaluations).
 */
export function createDuplicateGuard(): (optionId: number) => void {
  const seen: number[] = [];
  return (optionId) => {
    if (seen.includes(optionId)) {
      throw new EngineInputError('duplicate_option', 'optionId');
    }
    seen.push(optionId);
  };
}
