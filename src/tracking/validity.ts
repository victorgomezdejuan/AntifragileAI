import type { AssumptionState, AssumptionWeight } from '@/db';

/** Validez de una Decisión (`docs/domain-model.md`): derivada de sus Supuestos, nunca guardada ni editable. */
export const VALIDITY_VALUES = ['fresh', 'aging', 'stale'] as const;
export type Validity = (typeof VALIDITY_VALUES)[number];

export interface ValidityInput {
  weight: AssumptionWeight;
  state: AssumptionState;
}

/**
 * Stale si algún Supuesto Clave está Roto; si no, Aging si alguno está Debilitado o algún
 * Secundario está Roto; si no, Fresh (también con lista vacía: "todos Intacto" es vacuamente cierto).
 * Pura, sin I/O.
 */
export function deriveValidity(assumptions: readonly ValidityInput[]): Validity {
  if (assumptions.some((a) => a.weight === 'key' && a.state === 'broken')) return 'stale';
  if (assumptions.some((a) => a.state === 'weakened' || (a.weight === 'secondary' && a.state === 'broken'))) {
    return 'aging';
  }
  return 'fresh';
}
