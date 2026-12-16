/**
 * Heuristic Engine rule 1 (Reversibility): Ventana or Canica.
 * Canica only with positive facts: reversibility yes/partial, no Ruin risk and low/medium reversal
 * cost. Any other case (including an unknown fact) -> Ventana.
 * Pure and deterministic: does not mutate the input, no clock, randomness or IO.
 */
import { EngineInputError } from './errors';
import {
  LEVEL_VALUES,
  REVERSIBILITY_VALUES,
  RUIN_DOMAIN_VALUES,
  type DilemmaFacts,
  type OptionFacts,
} from './facts';
import { createDuplicateGuard, isOneOf, validateEnvelope, validateOptionBase } from './validation';
import { ENGINE_VERSION } from './version';

export type ReversibilityClass = 'ventana' | 'canica';

export type ReversibilityReason =
  // firm triggers
  | 'irreversible'
  | 'ruin_risk'
  | 'reversal_cost_high'
  // doubt
  | 'reversibility_unknown'
  | 'ruin_risk_unknown'
  | 'reversal_cost_unknown'
  // canica
  | 'reversible'
  | 'partially_reversible'
  | 'reversal_cost_low'
  | 'reversal_cost_medium'
  | 'no_ruin_risk';

export interface OptionReversibility {
  readonly optionId: number;
  readonly class: ReversibilityClass;
  /** Ventana caused only by unknown facts. */
  readonly byDoubt: boolean;
  /** Canonical order, no duplicates, never empty. */
  readonly reasons: readonly ReversibilityReason[];
}

export interface ReversibilityEvaluation {
  readonly engineVersion: string;
  /** Dilemma class: Ventana if any Option is Ventana. */
  readonly class: ReversibilityClass;
  /** Ventana and all of its Ventana Options are by doubt. */
  readonly byDoubt: boolean;
  /** Same order as the input. */
  readonly options: readonly OptionReversibility[];
}

const FIRM_REASONS: readonly ReversibilityReason[] = [
  'irreversible',
  'ruin_risk',
  'reversal_cost_high',
];

/** Validates at runtime the fields used by rule 1 (the input may come from JSON). */
function validateOption(facts: unknown): asserts facts is OptionFacts {
  const { reversibility, reversalCost, ruinRisk, ruinDomains } = validateOptionBase(facts);
  if (reversibility !== null && !isOneOf(REVERSIBILITY_VALUES, reversibility)) {
    throw new EngineInputError('invalid_fact_value', 'reversibility');
  }
  if (reversalCost !== null && !isOneOf(LEVEL_VALUES, reversalCost)) {
    throw new EngineInputError('invalid_fact_value', 'reversalCost');
  }
  if (ruinRisk !== null && typeof ruinRisk !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'ruinRisk');
  }
  if (!Array.isArray(ruinDomains) || !ruinDomains.every((d) => isOneOf(RUIN_DOMAIN_VALUES, d))) {
    throw new EngineInputError('invalid_fact_value', 'ruinDomains');
  }
}

/** Classifies one Option per rule 1. Throws `EngineInputError` if a value is invalid. */
export function classifyOptionReversibility(facts: OptionFacts): OptionReversibility {
  validateOption(facts);
  const { optionId, reversibility, reversalCost, ruinRisk } = facts;
  const reasons: ReversibilityReason[] = [];

  if (reversibility === 'no') reasons.push('irreversible');
  else if (reversibility === null) reasons.push('reversibility_unknown');

  if (ruinRisk === true) reasons.push('ruin_risk');
  else if (ruinRisk === null) reasons.push('ruin_risk_unknown');

  // If irreversible, the reversal cost does not apply and is ignored.
  if (reversibility !== 'no') {
    if (reversalCost === 'high') reasons.push('reversal_cost_high');
    else if (reversalCost === null) reasons.push('reversal_cost_unknown');
  }

  if (reasons.length > 0) {
    return {
      optionId,
      class: 'ventana',
      byDoubt: !reasons.some((r) => FIRM_REASONS.includes(r)),
      reasons,
    };
  }

  // No reasons: reversibility yes/partial, cost low/medium and ruinRisk false.
  return {
    optionId,
    class: 'canica',
    byDoubt: false,
    reasons: [
      reversibility === 'yes' ? 'reversible' : 'partially_reversible',
      reversalCost === 'low' ? 'reversal_cost_low' : 'reversal_cost_medium',
      'no_ruin_risk',
    ],
  };
}

/**
 * Classifies the Dilemma: Ventana if any received Option (including the status quo) is Ventana.
 * Only evaluates Facts confirmed by the user. The caller decides which Options to pass.
 */
export function classifyReversibility(facts: DilemmaFacts): ReversibilityEvaluation {
  validateEnvelope(facts);

  const checkDuplicate = createDuplicateGuard();
  const options = facts.options.map((option) => {
    const result = classifyOptionReversibility(option);
    checkDuplicate(result.optionId);
    return result;
  });

  const ventanas = options.filter((o) => o.class === 'ventana');
  const isVentana = ventanas.length > 0;
  return {
    engineVersion: ENGINE_VERSION,
    class: isVentana ? 'ventana' : 'canica',
    byDoubt: isVentana && ventanas.every((o) => o.byDoubt),
    options,
  };
}
