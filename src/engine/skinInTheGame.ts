/**
 * Heuristic Engine rule 6 (Skin in the Game): Signal per Option when the Option's consequences
 * fall on others that the decision-maker does not bear to a comparable degree (`affectsOthers`) or
 * when the Option relies on advice from someone who bears no consequences
 * (`reliesOnAdviceWithoutSkin`). Either one is enough ("or"). The Engine does not look at other
 * Options or read `isStatusQuo`, and never names or writes about the affected people or the
 * adviser (that is user/LLM and UI text).
 * When in doubt (`null`) the Signal is emitted if some way of completing the unknown facts would
 * trigger it, i.e. unless both facts are declared `false`.
 * Pure and deterministic: does not mutate the input, no clock, randomness or IO. Independent of R1–R5.
 */
import { EngineInputError } from './errors';
import type { DilemmaFacts, OptionFacts } from './facts';
import { createDuplicateGuard, validateEnvelope, validateOptionBase } from './validation';
import { ENGINE_VERSION } from './version';

export type SkinInTheGameReason =
  // consequences on others that the decision-maker does not bear
  | 'affects_others'
  | 'no_others_affected'
  | 'affects_others_unknown'
  // advice from someone who bears no consequences
  | 'advice_without_skin'
  | 'no_advice_without_skin'
  | 'advice_without_skin_unknown';

export interface OptionSkinInTheGame {
  readonly optionId: number;
  readonly signal: boolean;
  /** Signal emitted only because some fact is unknown. Always false if there is no Signal. */
  readonly byDoubt: boolean;
  /** Canonical order (affected people, advice), no duplicates, never empty. */
  readonly reasons: readonly SkinInTheGameReason[];
}

export interface SkinInTheGameSignal {
  readonly code: 'skin_in_the_game';
  readonly optionId: number;
  readonly byDoubt: boolean;
}

export interface SkinInTheGameEvaluation {
  readonly engineVersion: string;
  /** Same order as the input. */
  readonly options: readonly OptionSkinInTheGame[];
  /** One Signal per Option with `signal`, in input order. */
  readonly signals: readonly SkinInTheGameSignal[];
}

/** Validates at runtime the fields used by rule 6 (the input may come from JSON). */
function validateSkinInTheGameOption(facts: unknown): asserts facts is OptionFacts {
  const { affectsOthers, reliesOnAdviceWithoutSkin } = validateOptionBase(facts);
  if (affectsOthers !== null && typeof affectsOthers !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'affectsOthers');
  }
  if (reliesOnAdviceWithoutSkin !== null && typeof reliesOnAdviceWithoutSkin !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'reliesOnAdviceWithoutSkin');
  }
}

/** Skin in the Game Signal of one Option per rule 6. Throws `EngineInputError` if it is invalid. */
export function classifyOptionSkinInTheGame(facts: OptionFacts): OptionSkinInTheGame {
  validateSkinInTheGameOption(facts);
  const { optionId, affectsOthers, reliesOnAdviceWithoutSkin } = facts;

  // Only two facts declared `false` exclude the Signal.
  if (affectsOthers === false && reliesOnAdviceWithoutSkin === false) {
    return {
      optionId,
      signal: false,
      byDoubt: false,
      reasons: ['no_others_affected', 'no_advice_without_skin'],
    };
  }

  // One reason per fact not declared `false`, in canonical order.
  const reasons: SkinInTheGameReason[] = [];
  if (affectsOthers === true) reasons.push('affects_others');
  if (affectsOthers === null) reasons.push('affects_others_unknown');
  if (reliesOnAdviceWithoutSkin === true) reasons.push('advice_without_skin');
  if (reliesOnAdviceWithoutSkin === null) reasons.push('advice_without_skin_unknown');

  // Firm if some fact is `true`; otherwise the Signal is due only to doubt.
  const byDoubt = affectsOthers !== true && reliesOnAdviceWithoutSkin !== true;
  return { optionId, signal: true, byDoubt, reasons };
}

/**
 * Skin in the Game Signal of each received Option (including the status quo, with no special case)
 * and the list of Signals in input order. Only evaluates Facts confirmed by the user. No
 * aggregation to the Dilemma and no references between Options.
 */
export function classifySkinInTheGame(facts: DilemmaFacts): SkinInTheGameEvaluation {
  validateEnvelope(facts);

  const checkDuplicate = createDuplicateGuard();
  const options = facts.options.map((option) => {
    const result = classifyOptionSkinInTheGame(option);
    checkDuplicate(result.optionId);
    return result;
  });

  const signals: SkinInTheGameSignal[] = options
    .filter((o) => o.signal)
    .map((o) => ({ code: 'skin_in_the_game', optionId: o.optionId, byDoubt: o.byDoubt }));

  return { engineVersion: ENGINE_VERSION, options, signals };
}
