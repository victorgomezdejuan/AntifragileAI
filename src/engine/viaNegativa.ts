/**
 * Heuristic Engine rule 4 (Via Negativa): Via Negativa Signal per Option when the Option adds
 * complexity/commitments (`addsComplexity`) and there is a subtractive alternative
 * (`subtractiveAlternativeExists`), including "keep the status quo with a removal", declared on
 * the Option itself. The Engine does not look at other Options or read `isStatusQuo`, and never
 * writes or chooses the subtractive alternative (that is user/LLM and UI text).
 * When in doubt (`null`) the Signal is emitted if some way of completing the unknown facts would
 * trigger it (a prudence warning is never lost to doubt).
 * Pure and deterministic: does not mutate the input, no clock, randomness or IO. Independent of R1, R2 and R3.
 */
import { EngineInputError } from './errors';
import type { DilemmaFacts, OptionFacts } from './facts';
import { createDuplicateGuard, validateEnvelope, validateOptionBase } from './validation';
import { ENGINE_VERSION } from './version';

export type ViaNegativaReason =
  // added complexity
  | 'adds_complexity'
  | 'no_added_complexity'
  | 'adds_complexity_unknown'
  // subtractive alternative
  | 'subtractive_alternative'
  | 'no_subtractive_alternative'
  | 'subtractive_alternative_unknown';

export interface OptionViaNegativa {
  readonly optionId: number;
  readonly signal: boolean;
  /** Signal emitted only because some fact is unknown. Always false if there is no Signal. */
  readonly byDoubt: boolean;
  /** Canonical order (complexity, subtractive alternative), no duplicates, never empty. */
  readonly reasons: readonly ViaNegativaReason[];
}

export interface ViaNegativaSignal {
  readonly code: 'via_negativa';
  readonly optionId: number;
  readonly byDoubt: boolean;
}

export interface ViaNegativaEvaluation {
  readonly engineVersion: string;
  /** Same order as the input. */
  readonly options: readonly OptionViaNegativa[];
  /** One Signal per Option with `signal`, in input order. */
  readonly signals: readonly ViaNegativaSignal[];
}

/** Validates at runtime the fields used by rule 4 (the input may come from JSON). */
function validateViaNegativaOption(facts: unknown): asserts facts is OptionFacts {
  const { addsComplexity, subtractiveAlternativeExists } = validateOptionBase(facts);
  if (addsComplexity !== null && typeof addsComplexity !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'addsComplexity');
  }
  if (subtractiveAlternativeExists !== null && typeof subtractiveAlternativeExists !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'subtractiveAlternativeExists');
  }
}

/** Via Negativa Signal of one Option per rule 4. Throws `EngineInputError` if it is invalid. */
export function classifyOptionViaNegativa(facts: OptionFacts): OptionViaNegativa {
  validateViaNegativaOption(facts);
  const { optionId, addsComplexity, subtractiveAlternativeExists } = facts;

  // Declared facts that exclude the Signal.
  const excluding: ViaNegativaReason[] = [];
  if (addsComplexity === false) excluding.push('no_added_complexity');
  if (subtractiveAlternativeExists === false) excluding.push('no_subtractive_alternative');

  if (excluding.length > 0) {
    return { optionId, signal: false, byDoubt: false, reasons: excluding };
  }

  // No declared fact excludes it: Signal, by doubt if some fact is unknown.
  const reasons: ViaNegativaReason[] = [
    addsComplexity === true ? 'adds_complexity' : 'adds_complexity_unknown',
    subtractiveAlternativeExists === true
      ? 'subtractive_alternative'
      : 'subtractive_alternative_unknown',
  ];
  const byDoubt = addsComplexity === null || subtractiveAlternativeExists === null;
  return { optionId, signal: true, byDoubt, reasons };
}

/**
 * Via Negativa Signal of each received Option (including the status quo, with no special case) and
 * the list of Signals in input order. Only evaluates Facts confirmed by the user. No aggregation to
 * the Dilemma and no references between Options.
 */
export function classifyViaNegativa(facts: DilemmaFacts): ViaNegativaEvaluation {
  validateEnvelope(facts);

  const checkDuplicate = createDuplicateGuard();
  const options = facts.options.map((option) => {
    const result = classifyOptionViaNegativa(option);
    checkDuplicate(result.optionId);
    return result;
  });

  const signals: ViaNegativaSignal[] = options
    .filter((o) => o.signal)
    .map((o) => ({ code: 'via_negativa', optionId: o.optionId, byDoubt: o.byDoubt }));

  return { engineVersion: ENGINE_VERSION, options, signals };
}
