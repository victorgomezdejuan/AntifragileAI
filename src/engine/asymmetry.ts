/**
 * Heuristic Engine rule 2 (Asymmetry): convex / linear / concave Asymmetry Profile per Option
 * from declared facts (Ruin risk, L_max bounded or not and its magnitude, whether the harm
 * accelerates with the size of the setback, Upside open or bounded and, if bounded, whether it is
 * far larger than the maximum loss, and whether the Option gains from variability).
 * Ruin risk or unbounded L_max -> concave; no Ruin, bounded L_max and harm that accelerates
 * (fragility test, since 0.8.0) -> concave; otherwise the Upside step gives a convex candidate
 * (open Upside, or a bounded Upside far larger than a small L_max, U >> L) that is convex only if
 * the Option also gains from variability (since 0.8.0), else linear.
 * When in doubt (`null`), the worst profile compatible with the declared facts; never convex by
 * doubt. Every concave Option generates a Warning. No figures or probabilities.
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
  // fragility test (only with no Ruin and a bounded L_max, since 0.8.0)
  | 'harm_accelerates'
  | 'harm_acceleration_unknown'
  | 'harm_not_accelerating'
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
  | 'upside_magnitude_unknown'
  // gains from variability (only after a convex candidate or an open-by-doubt Upside, since 0.8.0)
  | 'gains_from_variability'
  | 'no_gains_from_variability'
  | 'gains_from_variability_unknown';

export interface OptionAsymmetry {
  readonly optionId: number;
  readonly profile: AsymmetryProfile;
  /** Some way of completing the unknown facts would give a strictly better profile. */
  readonly byDoubt: boolean;
  /**
   * Canonical order (Ruin, L_max, harm acceleration, L_max magnitude, Upside, Upside magnitude,
   * gains from variability), no duplicates, never empty.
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
  const { harmAccelerates, gainsFromVariability } = facts as Record<string, unknown>;
  if (harmAccelerates !== null && typeof harmAccelerates !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'harmAccelerates');
  }
  if (gainsFromVariability !== null && typeof gainsFromVariability !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'gainsFromVariability');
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
 * Provisional verdict of the 0.7.0 Upside step (no Ruin, bounded L_max, harm not accelerating):
 * `candidate` = would be convex (open Upside, or bounded Upside far larger than a small L_max);
 * `open_by_doubt` = some unknown Upside fact could make it a candidate; `linear_firm` = no
 * completion makes it a candidate (gains from variability is then not read).
 */
type UpsideVerdict = 'candidate' | 'open_by_doubt' | 'linear_firm';

interface UpsideStep {
  readonly verdict: UpsideVerdict;
  /** Upside-step reasons (L_max magnitude, Upside, Upside magnitude), canonical order. */
  readonly reasons: readonly AsymmetryReason[];
}

/**
 * Bounded Upside: candidate iff the L_max is small and the Upside far larger (U >> L); linear firm
 * if the L_max is medium/high (the Upside magnitude is not read) or the Upside is not far larger;
 * otherwise open by doubt.
 */
function classifyBoundedUpside(facts: OptionFacts): UpsideStep {
  const lMaxMagnitude = facts.lMax.magnitude;
  const upsideMagnitude = facts.upside.magnitude;

  if (lMaxMagnitude === 'medium' || lMaxMagnitude === 'high') {
    return {
      verdict: 'linear_firm',
      reasons: [L_MAX_MAGNITUDE_REASON[lMaxMagnitude], 'upside_bounded'],
    };
  }

  const reasons: AsymmetryReason[] = [
    lMaxMagnitude === null ? 'l_max_magnitude_unknown' : L_MAX_MAGNITUDE_REASON[lMaxMagnitude],
    'upside_bounded',
    upsideMagnitude === null ? 'upside_magnitude_unknown' : UPSIDE_MAGNITUDE_REASON[upsideMagnitude],
  ];
  if (upsideMagnitude === 'not_much_larger') return { verdict: 'linear_firm', reasons };
  if (lMaxMagnitude === 'low' && upsideMagnitude === 'much_larger') {
    return { verdict: 'candidate', reasons };
  }
  // Some magnitude is unknown and completing it could give a candidate.
  return { verdict: 'open_by_doubt', reasons };
}

/** The 0.7.0 Upside step: open -> candidate, bounded -> U >> L, unknown -> open by doubt. */
function classifyUpside(facts: OptionFacts): UpsideStep {
  const shape = facts.upside.shape;
  if (shape === 'open') return { verdict: 'candidate', reasons: ['upside_open'] };
  if (shape === 'bounded') return classifyBoundedUpside(facts);
  return { verdict: 'open_by_doubt', reasons: ['upside_unknown'] };
}

/** Asymmetry Profile of one Option per rule 2. Throws `EngineInputError` if it is invalid. */
export function classifyOptionAsymmetry(facts: OptionFacts): OptionAsymmetry {
  validateAsymmetryOption(facts);
  const { optionId, ruinRisk, harmAccelerates, gainsFromVariability } = facts;
  const boundedness = facts.lMax.boundedness;
  const concaveReasons: AsymmetryReason[] = [];

  if (ruinRisk === true) concaveReasons.push('ruin_risk');
  else if (ruinRisk === null) concaveReasons.push('ruin_risk_unknown');

  if (boundedness === 'unbounded') concaveReasons.push('l_max_unbounded');
  else if (boundedness === null) concaveReasons.push('l_max_unknown');

  if (concaveReasons.length > 0) {
    // Concave: neither the harm acceleration, the Upside nor the gains are read. By doubt if no
    // reason is firm.
    const firm = concaveReasons.includes('ruin_risk') || concaveReasons.includes('l_max_unbounded');
    return { optionId, profile: 'concave', byDoubt: !firm, reasons: concaveReasons };
  }

  // No Ruin and bounded L_max: the fragility test decides first.
  const base: AsymmetryReason[] = ['no_ruin_risk', 'l_max_bounded'];
  if (harmAccelerates === true) {
    return {
      optionId,
      profile: 'concave',
      byDoubt: false,
      reasons: [...base, 'harm_accelerates'],
    };
  }
  if (harmAccelerates === null) {
    return {
      optionId,
      profile: 'concave',
      byDoubt: true,
      reasons: [...base, 'harm_acceleration_unknown'],
    };
  }

  // Harm does not accelerate: the Upside step, then gains from variability.
  const upside = classifyUpside(facts);
  const reasons: AsymmetryReason[] = [...base, 'harm_not_accelerating', ...upside.reasons];
  if (upside.verdict === 'linear_firm') {
    return { optionId, profile: 'linear', byDoubt: false, reasons };
  }
  if (gainsFromVariability === false) {
    return {
      optionId,
      profile: 'linear',
      byDoubt: false,
      reasons: [...reasons, 'no_gains_from_variability'],
    };
  }
  if (gainsFromVariability === true && upside.verdict === 'candidate') {
    return {
      optionId,
      profile: 'convex',
      byDoubt: false,
      reasons: [...reasons, 'gains_from_variability'],
    };
  }
  // Some unknown fact (gains or the Upside) could still make it convex: never convex by doubt.
  return {
    optionId,
    profile: 'linear',
    byDoubt: true,
    reasons: [
      ...reasons,
      gainsFromVariability === null ? 'gains_from_variability_unknown' : 'gains_from_variability',
    ],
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
