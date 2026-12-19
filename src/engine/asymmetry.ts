/**
 * Heuristic Engine rule 2 (Asymmetry): convex / linear / concave Asymmetry Profile per Option
 * from declared facts (Ruin risk, L_max bounded or not and its magnitude, Upside open or bounded
 * and, if bounded, whether it is far larger than the maximum loss). Ruin risk or unbounded L_max
 * -> concave; bounded L_max without Ruin and open Upside -> convex; bounded Upside -> convex only
 * if the L_max is small (`low`) and the Upside far larger (`much_larger`, U >> L), otherwise
 * linear. When in doubt (`null`), the worst profile compatible with the declared facts.
 * Every concave Option generates a Warning. No figures or probabilities.
 * Pure and deterministic: does not mutate the input, no clock, randomness or IO. Independent of rule 1.
 */
import { EngineInputError } from './errors';
import {
  BOUNDEDNESS_VALUES,
  LEVEL_VALUES,
  UPSIDE_MAGNITUDE_VALUES,
  UPSIDE_SHAPE_VALUES,
  type DilemmaFacts,
  type OptionFacts,
} from './facts';
import { createDuplicateGuard, isOneOf, validateEnvelope, validateOptionBase } from './validation';
import { ENGINE_VERSION } from './version';

export type AsymmetryProfile = 'convex' | 'linear' | 'concave';

export type AsymmetryReason =
  // firm concave
  | 'ruin_risk'
  | 'l_max_unbounded'
  // concave by doubt
  | 'ruin_risk_unknown'
  | 'l_max_unknown'
  // basis for linear/convex
  | 'no_ruin_risk'
  | 'l_max_bounded'
  // L_max magnitude (only with a bounded Upside)
  | 'l_max_magnitude_low'
  | 'l_max_magnitude_medium'
  | 'l_max_magnitude_high'
  | 'l_max_magnitude_unknown'
  // convex / linear / linear by doubt
  | 'upside_open'
  | 'upside_bounded'
  | 'upside_unknown'
  // Upside magnitude (only with a bounded Upside and a low/unknown L_max magnitude)
  | 'upside_much_larger'
  | 'upside_not_much_larger'
  | 'upside_magnitude_unknown';

export interface OptionAsymmetry {
  readonly optionId: number;
  readonly profile: AsymmetryProfile;
  /** Some way of completing the unknown facts would give a strictly better profile. */
  readonly byDoubt: boolean;
  /**
   * Canonical order (Ruin, L_max, L_max magnitude, Upside, Upside magnitude), no duplicates,
   * never empty.
   */
  readonly reasons: readonly AsymmetryReason[];
}

export interface AsymmetryWarning {
  readonly code: 'concave_profile';
  readonly optionId: number;
  readonly byDoubt: boolean;
}

export interface AsymmetryEvaluation {
  readonly engineVersion: string;
  /** Same order as the input. */
  readonly options: readonly OptionAsymmetry[];
  /** One Warning per concave Option, in input order. */
  readonly warnings: readonly AsymmetryWarning[];
}

/** Validates at runtime the fields used by rule 2 (the input may come from JSON). */
function validateAsymmetryOption(facts: unknown): asserts facts is OptionFacts {
  const { ruinRisk, lMax, upside } = validateOptionBase(facts);
  if (ruinRisk !== null && typeof ruinRisk !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'ruinRisk');
  }
  if (lMax === null || typeof lMax !== 'object') {
    throw new EngineInputError('invalid_fact_value', 'lMax');
  }
  const { boundedness, magnitude: lMaxMagnitude } = lMax as Record<string, unknown>;
  if (boundedness !== null && !isOneOf(BOUNDEDNESS_VALUES, boundedness)) {
    throw new EngineInputError('invalid_fact_value', 'lMax.boundedness');
  }
  if (lMaxMagnitude !== null && !isOneOf(LEVEL_VALUES, lMaxMagnitude)) {
    throw new EngineInputError('invalid_fact_value', 'lMax.magnitude');
  }
  if (upside === null || typeof upside !== 'object') {
    throw new EngineInputError('invalid_fact_value', 'upside');
  }
  const { shape, magnitude: upsideMagnitude } = upside as Record<string, unknown>;
  if (shape !== null && !isOneOf(UPSIDE_SHAPE_VALUES, shape)) {
    throw new EngineInputError('invalid_fact_value', 'upside.shape');
  }
  if (upsideMagnitude !== null && !isOneOf(UPSIDE_MAGNITUDE_VALUES, upsideMagnitude)) {
    throw new EngineInputError('invalid_fact_value', 'upside.magnitude');
  }
}

const L_MAX_MAGNITUDE_REASON = {
  low: 'l_max_magnitude_low',
  medium: 'l_max_magnitude_medium',
  high: 'l_max_magnitude_high',
} as const satisfies Record<string, AsymmetryReason>;

const UPSIDE_MAGNITUDE_REASON = {
  much_larger: 'upside_much_larger',
  not_much_larger: 'upside_not_much_larger',
} as const satisfies Record<string, AsymmetryReason>;

/**
 * No Ruin, bounded L_max and bounded Upside: convex (firm) iff the L_max is small and the Upside
 * far larger (U >> L); linear (firm) if the L_max is medium/high (the Upside magnitude is not
 * read) or the Upside is not far larger; otherwise linear by doubt, never convex by doubt.
 */
function classifyBoundedUpside(facts: OptionFacts): OptionAsymmetry {
  const { optionId } = facts;
  const lMaxMagnitude = facts.lMax.magnitude;
  const upsideMagnitude = facts.upside.magnitude;
  const base: AsymmetryReason[] = ['no_ruin_risk', 'l_max_bounded'];

  if (lMaxMagnitude === 'medium' || lMaxMagnitude === 'high') {
    return {
      optionId,
      profile: 'linear',
      byDoubt: false,
      reasons: [...base, L_MAX_MAGNITUDE_REASON[lMaxMagnitude], 'upside_bounded'],
    };
  }

  const reasons: AsymmetryReason[] = [
    ...base,
    lMaxMagnitude === null ? 'l_max_magnitude_unknown' : L_MAX_MAGNITUDE_REASON[lMaxMagnitude],
    'upside_bounded',
    upsideMagnitude === null ? 'upside_magnitude_unknown' : UPSIDE_MAGNITUDE_REASON[upsideMagnitude],
  ];
  if (upsideMagnitude === 'not_much_larger') {
    return { optionId, profile: 'linear', byDoubt: false, reasons };
  }
  if (lMaxMagnitude === 'low' && upsideMagnitude === 'much_larger') {
    return { optionId, profile: 'convex', byDoubt: false, reasons };
  }
  // Some magnitude is unknown and completing it could give convex.
  return { optionId, profile: 'linear', byDoubt: true, reasons };
}

/** Asymmetry Profile of one Option per rule 2. Throws `EngineInputError` if it is invalid. */
export function classifyOptionAsymmetry(facts: OptionFacts): OptionAsymmetry {
  validateAsymmetryOption(facts);
  const { optionId, ruinRisk } = facts;
  const boundedness = facts.lMax.boundedness;
  const shape = facts.upside.shape;
  const concaveReasons: AsymmetryReason[] = [];

  if (ruinRisk === true) concaveReasons.push('ruin_risk');
  else if (ruinRisk === null) concaveReasons.push('ruin_risk_unknown');

  if (boundedness === 'unbounded') concaveReasons.push('l_max_unbounded');
  else if (boundedness === null) concaveReasons.push('l_max_unknown');

  if (concaveReasons.length > 0) {
    // Concave: the Upside has no influence. It is by doubt if no reason is firm.
    const firm = concaveReasons.includes('ruin_risk') || concaveReasons.includes('l_max_unbounded');
    return { optionId, profile: 'concave', byDoubt: !firm, reasons: concaveReasons };
  }

  // No Ruin and bounded L_max: the Upside shape decides.
  if (shape === 'open') {
    return {
      optionId,
      profile: 'convex',
      byDoubt: false,
      reasons: ['no_ruin_risk', 'l_max_bounded', 'upside_open'],
    };
  }
  if (shape === 'bounded') return classifyBoundedUpside(facts);
  // Unknown Upside: never convex.
  return {
    optionId,
    profile: 'linear',
    byDoubt: true,
    reasons: ['no_ruin_risk', 'l_max_bounded', 'upside_unknown'],
  };
}

/**
 * Asymmetry Profile of each received Option (including the status quo) and one Warning per concave
 * Option. Only evaluates Facts confirmed by the user. There is no aggregate Dilemma profile.
 */
export function classifyAsymmetry(facts: DilemmaFacts): AsymmetryEvaluation {
  validateEnvelope(facts);

  const checkDuplicate = createDuplicateGuard();
  const options = facts.options.map((option) => {
    const result = classifyOptionAsymmetry(option);
    checkDuplicate(result.optionId);
    return result;
  });

  const warnings: AsymmetryWarning[] = options
    .filter((o) => o.profile === 'concave')
    .map((o) => ({ code: 'concave_profile', optionId: o.optionId, byDoubt: o.byDoubt }));

  return { engineVersion: ENGINE_VERSION, options, warnings };
}
