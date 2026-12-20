/**
 * Heuristic Engine rule 8 (Iatrogenics; Taleb, *Antifragile*, book III: iatrogenics and naive
 * interventionism, the burden of proof falls on whoever proposes to intervene): Signal on an Option
 * that adds complexity (`addsComplexity`, R4's fact) and whose R2 Asymmetry Profile is worse than
 * the status quo's (concave < linear < convex).
 *
 * It is the first rule that reads `isStatusQuo` and the first that reads another rule's output: it
 * reuses R2 through `classifyOptionAsymmetry` (only `profile` and `byDoubt`), never re-encoding it.
 * The status quo is never flagged and is never referenced in the output (no status quo id, profile
 * or text: only codes, booleans, `optionId` and `engineVersion`).
 * When in doubt (`null`, or an R2 profile by doubt) the Signal is emitted if the Option could be
 * worse than the status quo: a by-doubt status quo is treated as possibly convex (conservative
 * over-approximation). Firm only with `addsComplexity = true`, the Option's profile not by doubt and
 * strictly below the status quo's. `null` is never read as `false` or `true`.
 * Pure and deterministic: does not mutate the input, no clock, randomness or IO.
 */
import { classifyOptionAsymmetry, type AsymmetryProfile, type OptionAsymmetry } from './asymmetry';
import { EngineInputError } from './errors';
import type { DilemmaFacts, OptionFacts } from './facts';
import { createDuplicateGuard, validateEnvelope, validateOptionBase } from './validation';
import { ENGINE_VERSION } from './version';

export type IatrogenicsReason =
  // the Option is the status quo (never flagged)
  | 'is_status_quo'
  // added complexity
  | 'adds_complexity'
  | 'no_added_complexity'
  | 'adds_complexity_unknown'
  // comparison with the status quo's Asymmetry Profile
  | 'worse_than_status_quo'
  | 'worse_than_status_quo_unknown'
  | 'not_worse_than_status_quo'
  | 'no_status_quo';

export interface OptionIatrogenics {
  readonly optionId: number;
  readonly signal: boolean;
  /** Signal emitted only because some fact or profile is unknown. False without Signal. */
  readonly byDoubt: boolean;
  /** Canonical order (complexity, comparison), no duplicates, never empty. */
  readonly reasons: readonly IatrogenicsReason[];
}

export interface IatrogenicsSignal {
  readonly code: 'iatrogenics';
  readonly optionId: number;
  readonly byDoubt: boolean;
}

export interface IatrogenicsEvaluation {
  readonly engineVersion: string;
  /** Same order as the input. */
  readonly options: readonly OptionIatrogenics[];
  /** One Signal per Option with `signal`, in input order. */
  readonly signals: readonly IatrogenicsSignal[];
}

/** Internal comparison of an Option with the status quo (not emitted). */
type Comparison = 'worse' | 'worse_unknown' | 'not_worse';

const RANK: Record<AsymmetryProfile, number> = { concave: 0, linear: 1, convex: 2 };

const COMPARISON_REASON = {
  worse: 'worse_than_status_quo',
  worse_unknown: 'worse_than_status_quo_unknown',
  not_worse: 'not_worse_than_status_quo',
} as const satisfies Record<Comparison, IatrogenicsReason>;

/**
 * Validates at runtime the fields used by rule 8 (the input may come from JSON), in order: base,
 * `isStatusQuo`, `addsComplexity`, then R2's own validation (returns its outcome).
 */
function validateAndProfile(facts: unknown): OptionAsymmetry {
  const { isStatusQuo, addsComplexity } = validateOptionBase(facts);
  if (typeof isStatusQuo !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'isStatusQuo');
  }
  if (addsComplexity !== null && typeof addsComplexity !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'addsComplexity');
  }
  return classifyOptionAsymmetry(facts as OptionFacts);
}

/**
 * R2 gives the worst compatible profile; `byDoubt` = a strictly better one is possible. Firm worse
 * needs the Option not by doubt; a by-doubt status quo could be convex.
 */
function compare(option: OptionAsymmetry, statusQuo: OptionAsymmetry): Comparison {
  const rank = RANK[option.profile];
  if (!option.byDoubt && rank < RANK[statusQuo.profile]) return 'worse';
  const statusQuoBest = statusQuo.byDoubt ? RANK.convex : RANK[statusQuo.profile];
  if (rank < statusQuoBest) return 'worse_unknown';
  return 'not_worse';
}

function classifyOne(
  option: OptionFacts,
  profile: OptionAsymmetry,
  statusQuo: OptionAsymmetry | null,
): OptionIatrogenics {
  const { optionId, addsComplexity } = option;

  if (option.isStatusQuo) {
    return { optionId, signal: false, byDoubt: false, reasons: ['is_status_quo'] };
  }
  if (addsComplexity === false) {
    // The status quo is not read.
    return { optionId, signal: false, byDoubt: false, reasons: ['no_added_complexity'] };
  }

  const complexity: IatrogenicsReason = addsComplexity === true ? 'adds_complexity' : 'adds_complexity_unknown';
  if (statusQuo === null) {
    return { optionId, signal: false, byDoubt: false, reasons: [complexity, 'no_status_quo'] };
  }

  const comparison = compare(profile, statusQuo);
  const reasons: IatrogenicsReason[] = [complexity, COMPARISON_REASON[comparison]];
  if (comparison === 'not_worse') return { optionId, signal: false, byDoubt: false, reasons };

  // Firm only when complexity is declared and the Option is firmly worse.
  const byDoubt = !(addsComplexity === true && comparison === 'worse');
  return { optionId, signal: true, byDoubt, reasons };
}

/**
 * Iatrogenics Signal of each received Option against the status quo of the input, and the list of
 * Signals in input order. Only evaluates Facts confirmed by the user. Every Option is validated
 * before any comparison; more than one status quo is invalid input; no status quo means no Signal.
 */
export function classifyIatrogenics(facts: DilemmaFacts): IatrogenicsEvaluation {
  validateEnvelope(facts);

  const checkDuplicate = createDuplicateGuard();
  const profiles = facts.options.map((option) => {
    const profile = validateAndProfile(option);
    checkDuplicate(option.optionId);
    return profile;
  });

  const statusQuoIndexes = facts.options.flatMap((option, index) => (option.isStatusQuo ? [index] : []));
  if (statusQuoIndexes.length > 1) {
    throw new EngineInputError('invalid_fact_value', 'isStatusQuo');
  }
  const statusQuo = statusQuoIndexes.length === 1 ? profiles[statusQuoIndexes[0]] : null;

  const options = facts.options.map((option, index) => classifyOne(option, profiles[index], statusQuo));

  const signals: IatrogenicsSignal[] = options
    .filter((o) => o.signal)
    .map((o) => ({ code: 'iatrogenics', optionId: o.optionId, byDoubt: o.byDoubt }));

  return { engineVersion: ENGINE_VERSION, options, signals };
}
