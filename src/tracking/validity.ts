import type { AssumptionState, AssumptionWeight } from '@/db';

/** Validity of a Decision (`docs/domain-model.md`): derived from its Assumptions, never stored or editable. */
export const VALIDITY_VALUES = ['fresh', 'aging', 'stale'] as const;
export type Validity = (typeof VALIDITY_VALUES)[number];

export interface ValidityInput {
  weight: AssumptionWeight;
  state: AssumptionState;
}

/**
 * Stale if any Key Assumption is Broken; otherwise Aging if any is Weakened or any Secondary is
 * Broken; otherwise Fresh (also with an empty list: "all Intact" is vacuously true).
 * Pure, no I/O.
 */
export function deriveValidity(assumptions: readonly ValidityInput[]): Validity {
  if (assumptions.some((a) => a.weight === 'key' && a.state === 'broken')) return 'stale';
  if (assumptions.some((a) => a.state === 'weakened' || (a.weight === 'secondary' && a.state === 'broken'))) {
    return 'aging';
  }
  return 'fresh';
}
