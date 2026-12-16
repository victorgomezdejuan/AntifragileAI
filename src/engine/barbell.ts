/**
 * Heuristic Engine rule 3 (Barbell): Barbell Signal per "middle-ground" Option, i.e. one with a
 * bounded but not small L_max (magnitude `medium` or `high`) and a bounded Upside: the "moderate
 * middle" that is better split into an ultra-safe core and a small convex bet.
 * When in doubt (`null`) the Signal is emitted if some way of completing the unknown facts would
 * trigger it (a prudence warning is never lost to doubt). Barbell at the decision level, never at
 * the portfolio level: the Signal is structural, with no allocation figures (the "~90/10" is UI text).
 * Pure and deterministic: does not mutate the input, no clock, randomness or IO. Independent of R1 and R2.
 */
import { EngineInputError } from './errors';
import {
  BOUNDEDNESS_VALUES,
  LEVEL_VALUES,
  UPSIDE_SHAPE_VALUES,
  type DilemmaFacts,
  type OptionFacts,
} from './facts';
import { createDuplicateGuard, isOneOf, validateEnvelope, validateOptionBase } from './validation';
import { ENGINE_VERSION } from './version';

export type BarbellReason =
  // L_max bounded or not
  | 'l_max_bounded'
  | 'l_max_unbounded'
  | 'l_max_unknown'
  // L_max magnitude (only if L_max is not unbounded)
  | 'l_max_magnitude_low'
  | 'l_max_magnitude_medium'
  | 'l_max_magnitude_high'
  | 'l_max_magnitude_unknown'
  // Upside shape
  | 'upside_bounded'
  | 'upside_open'
  | 'upside_unknown';

export interface OptionBarbell {
  readonly optionId: number;
  readonly signal: boolean;
  /** Signal emitted only because some fact is unknown. Always false if there is no Signal. */
  readonly byDoubt: boolean;
  /** Canonical order (L_max bounded, magnitude, Upside), no duplicates, never empty. */
  readonly reasons: readonly BarbellReason[];
}

export interface BarbellSignal {
  readonly code: 'barbell';
  readonly optionId: number;
  readonly byDoubt: boolean;
}

export interface BarbellEvaluation {
  readonly engineVersion: string;
  /** Same order as the input. */
  readonly options: readonly OptionBarbell[];
  /** One Signal per Option with `signal`, in input order. */
  readonly signals: readonly BarbellSignal[];
}

/** Validates at runtime the fields used by rule 3 (the input may come from JSON). */
function validateBarbellOption(facts: unknown): asserts facts is OptionFacts {
  const { lMax, upside } = validateOptionBase(facts);
  if (lMax === null || typeof lMax !== 'object') {
    throw new EngineInputError('invalid_fact_value', 'lMax');
  }
  const { boundedness, magnitude } = lMax as Record<string, unknown>;
  if (boundedness !== null && !isOneOf(BOUNDEDNESS_VALUES, boundedness)) {
    throw new EngineInputError('invalid_fact_value', 'lMax.boundedness');
  }
  if (magnitude !== null && !isOneOf(LEVEL_VALUES, magnitude)) {
    throw new EngineInputError('invalid_fact_value', 'lMax.magnitude');
  }
  if (upside === null || typeof upside !== 'object') {
    throw new EngineInputError('invalid_fact_value', 'upside');
  }
  const { shape } = upside as Record<string, unknown>;
  if (shape !== null && !isOneOf(UPSIDE_SHAPE_VALUES, shape)) {
    throw new EngineInputError('invalid_fact_value', 'upside.shape');
  }
}

/** Barbell Signal of one Option per rule 3. Throws `EngineInputError` if it is invalid. */
export function classifyOptionBarbell(facts: OptionFacts): OptionBarbell {
  validateBarbellOption(facts);
  const { optionId } = facts;
  const boundedness = facts.lMax.boundedness;
  const magnitude = facts.lMax.magnitude;
  const shape = facts.upside.shape;

  // Declared facts that exclude the Signal (the magnitude of an unbounded L_max is not read).
  const excluding: BarbellReason[] = [];
  if (boundedness === 'unbounded') excluding.push('l_max_unbounded');
  else if (magnitude === 'low') excluding.push('l_max_magnitude_low');
  if (shape === 'open') excluding.push('upside_open');

  if (excluding.length > 0) {
    return { optionId, signal: false, byDoubt: false, reasons: excluding };
  }

  // No declared fact excludes it: Signal, by doubt if some fact is unknown.
  const reasons: BarbellReason[] = [
    boundedness === 'bounded' ? 'l_max_bounded' : 'l_max_unknown',
    magnitude === 'medium'
      ? 'l_max_magnitude_medium'
      : magnitude === 'high'
        ? 'l_max_magnitude_high'
        : 'l_max_magnitude_unknown',
    shape === 'bounded' ? 'upside_bounded' : 'upside_unknown',
  ];
  const byDoubt = boundedness === null || magnitude === null || shape === null;
  return { optionId, signal: true, byDoubt, reasons };
}

/**
 * Barbell Signal of each received Option (including the status quo, with no special case) and the
 * list of Signals in input order. Only evaluates Facts confirmed by the user. No aggregation to the
 * Dilemma: "the chosen Option" is resolved by whoever consumes that Option's Signal.
 */
export function classifyBarbell(facts: DilemmaFacts): BarbellEvaluation {
  validateEnvelope(facts);

  const checkDuplicate = createDuplicateGuard();
  const options = facts.options.map((option) => {
    const result = classifyOptionBarbell(option);
    checkDuplicate(result.optionId);
    return result;
  });

  const signals: BarbellSignal[] = options
    .filter((o) => o.signal)
    .map((o) => ({ code: 'barbell', optionId: o.optionId, byDoubt: o.byDoubt }));

  return { engineVersion: ENGINE_VERSION, options, signals };
}
