/**
 * Validación compartida por las reglas del Motor Heurístico (uso interno; no se re-exporta en
 * `index.ts`). La entrada puede venir de JSON, así que se comprueba en tiempo de ejecución.
 * Los mensajes de error nombran el campo, nunca su valor.
 */
import { EngineInputError } from './errors';

export function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value);
}

/**
 * Comprueba el sobre de Hechos: objeto, confirmado por el usuario y con al menos una Opción.
 * Devuelve las Opciones tal cual (sin validar cada una).
 */
export function validateEnvelope(hechos: unknown): readonly unknown[] {
  if (hechos === null || typeof hechos !== 'object') {
    throw new EngineInputError('invalid_fact_value', 'hechos');
  }
  const { confirmedByUser, options } = hechos as Record<string, unknown>;
  if (confirmedByUser !== true) {
    throw new EngineInputError('facts_not_confirmed');
  }
  if (!Array.isArray(options) || options.length === 0) {
    throw new EngineInputError('no_options');
  }
  return options as readonly unknown[];
}

/** Comprobación base de una Opción: es un objeto y `optionId` es un entero > 0. */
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
 * Detector de `optionId` duplicados dentro de un Dilema. Cada llamada a `createDuplicateGuard`
 * devuelve un detector nuevo (sin estado compartido entre evaluaciones).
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
