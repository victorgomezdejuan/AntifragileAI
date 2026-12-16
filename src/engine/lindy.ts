/**
 * Heuristic Engine rule 5 (Lindy): Lindy Signal per Option when the Option relies on an untested
 * novelty (`reliesOnUntestedNovelty`) and there is an equivalent long-standing practice
 * (`longStandingAlternativeExists`), declared on the Option itself. A novelty without a
 * long-standing equivalent gets no Signal. The Engine does not look at other Options or read
 * `isStatusQuo`, never computes or emits ages, years or durations, and never names or writes the
 * long-standing practice (that is user/LLM and UI text).
 * When in doubt (`null`) the Signal is emitted if some way of completing the unknown facts would
 * trigger it (a prudence warning is never lost to doubt).
 * Pure and deterministic: does not mutate the input, no clock, randomness or IO. Independent of R1–R4.
 */
import { EngineInputError } from './errors';
import type { DilemmaFacts, OptionFacts } from './facts';
import { createDuplicateGuard, validateEnvelope, validateOptionBase } from './validation';
import { ENGINE_VERSION } from './version';

export type LindyReason =
  // untested novelty
  | 'relies_on_novelty'
  | 'no_novelty_reliance'
  | 'relies_on_novelty_unknown'
  // equivalent long-standing practice
  | 'long_standing_alternative'
  | 'no_long_standing_alternative'
  | 'long_standing_alternative_unknown';

export interface OptionLindy {
  readonly optionId: number;
  readonly signal: boolean;
  /** Signal emitted only because some fact is unknown. Always false if there is no Signal. */
  readonly byDoubt: boolean;
  /** Canonical order (novelty, long-standing practice), no duplicates, never empty. */
  readonly reasons: readonly LindyReason[];
}

export interface LindySignal {
  readonly code: 'lindy';
  readonly optionId: number;
  readonly byDoubt: boolean;
}

export interface LindyEvaluation {
  readonly engineVersion: string;
  /** Same order as the input. */
  readonly options: readonly OptionLindy[];
  /** One Signal per Option with `signal`, in input order. */
  readonly signals: readonly LindySignal[];
}

/** Validates at runtime the fields used by rule 5 (the input may come from JSON). */
function validateLindyOption(facts: unknown): asserts facts is OptionFacts {
  const { reliesOnUntestedNovelty, longStandingAlternativeExists } = validateOptionBase(facts);
  if (reliesOnUntestedNovelty !== null && typeof reliesOnUntestedNovelty !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'reliesOnUntestedNovelty');
  }
  if (longStandingAlternativeExists !== null && typeof longStandingAlternativeExists !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'longStandingAlternativeExists');
  }
}

/** Lindy Signal of one Option per rule 5. Throws `EngineInputError` if it is invalid. */
export function classifyOptionLindy(facts: OptionFacts): OptionLindy {
  validateLindyOption(facts);
  const { optionId, reliesOnUntestedNovelty, longStandingAlternativeExists } = facts;

  // Declared facts that exclude the Signal.
  const excluding: LindyReason[] = [];
  if (reliesOnUntestedNovelty === false) excluding.push('no_novelty_reliance');
  if (longStandingAlternativeExists === false) excluding.push('no_long_standing_alternative');

  if (excluding.length > 0) {
    return { optionId, signal: false, byDoubt: false, reasons: excluding };
  }

  // No declared fact excludes it: Signal, by doubt if some fact is unknown.
  const reasons: LindyReason[] = [
    reliesOnUntestedNovelty === true ? 'relies_on_novelty' : 'relies_on_novelty_unknown',
    longStandingAlternativeExists === true
      ? 'long_standing_alternative'
      : 'long_standing_alternative_unknown',
  ];
  const byDoubt = reliesOnUntestedNovelty === null || longStandingAlternativeExists === null;
  return { optionId, signal: true, byDoubt, reasons };
}

/**
 * Lindy Signal of each received Option (including the status quo, with no special case) and the
 * list of Signals in input order. Only evaluates Facts confirmed by the user. No aggregation to the
 * Dilemma and no references between Options.
 */
export function classifyLindy(facts: DilemmaFacts): LindyEvaluation {
  validateEnvelope(facts);

  const checkDuplicate = createDuplicateGuard();
  const options = facts.options.map((option) => {
    const result = classifyOptionLindy(option);
    checkDuplicate(result.optionId);
    return result;
  });

  const signals: LindySignal[] = options
    .filter((o) => o.signal)
    .map((o) => ({ code: 'lindy', optionId: o.optionId, byDoubt: o.byDoubt }));

  return { engineVersion: ENGINE_VERSION, options, signals };
}
