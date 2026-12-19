/**
 * Heuristic Engine rule 7 (Optionality; Taleb, *Antifragile*, book IV: "the option is a substitute
 * for knowledge", the right but not the obligation): Signal on an Option that closes future options
 * (`locksIn = true` and `opensOptions = false`) while another Option keeps them open
 * (`locksIn = false` or `opensOptions = true`).
 *
 * It is the first rule that compares Options: it reads the other Options' R7 facts (their posture)
 * and nothing else from them (no texts, no other rules). It treats the status quo like any other
 * Option (no `isStatusQuo` special case) and never names or references the open alternative in its
 * output (only codes, booleans, `optionId` and `engineVersion`).
 * When in doubt (`null`) the Signal is emitted if some way of completing the unknown facts, of the
 * Option or of the others, would trigger it; it is firm only when the Option is closing and some
 * other Option is declared open. `null` is never read as `false` or `true`.
 * Pure and deterministic: does not mutate the input, no clock, randomness or IO. Independent of R1–R6.
 */
import { EngineInputError } from './errors';
import type { DilemmaFacts, OptionFacts } from './facts';
import { createDuplicateGuard, validateEnvelope, validateOptionBase } from './validation';
import { ENGINE_VERSION } from './version';

export type OptionalityReason =
  // lock-in
  | 'locks_in'
  | 'no_lock_in'
  | 'lock_in_unknown'
  // new choices without obligation
  | 'opens_options'
  | 'no_new_options'
  | 'opens_options_unknown'
  // another Option keeps the options open
  | 'open_alternative'
  | 'open_alternative_unknown'
  | 'no_open_alternative';

export interface OptionOptionality {
  readonly optionId: number;
  readonly signal: boolean;
  /** Signal emitted only because some fact (of this or another Option) is unknown. False without Signal. */
  readonly byDoubt: boolean;
  /** Canonical order (lock-in, new choices, alternative), no duplicates, never empty. */
  readonly reasons: readonly OptionalityReason[];
}

export interface OptionalitySignal {
  readonly code: 'optionality';
  readonly optionId: number;
  readonly byDoubt: boolean;
}

export interface OptionalityEvaluation {
  readonly engineVersion: string;
  /** Same order as the input. */
  readonly options: readonly OptionOptionality[];
  /** One Signal per Option with `signal`, in input order. */
  readonly signals: readonly OptionalitySignal[];
}

/** Internal posture of an Option from its own R7 facts (not emitted). */
type Posture = 'open' | 'closing' | 'unknown';

/** Validates at runtime the fields used by rule 7 (the input may come from JSON). */
function validateOptionalityOption(facts: unknown): asserts facts is OptionFacts {
  const { locksIn, opensOptions } = validateOptionBase(facts);
  if (locksIn !== null && typeof locksIn !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'locksIn');
  }
  if (opensOptions !== null && typeof opensOptions !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'opensOptions');
  }
}

/** A declared `locksIn = false` or `opensOptions = true` excludes closing. */
function postureOf({ locksIn, opensOptions }: OptionFacts): Posture {
  if (locksIn === false || opensOptions === true) return 'open';
  if (locksIn === true && opensOptions === false) return 'closing';
  return 'unknown';
}

function classifyOne(option: OptionFacts, posture: Posture, others: readonly Posture[]): OptionOptionality {
  const { optionId, locksIn, opensOptions } = option;

  if (posture === 'open') {
    // Only the declared facts that exclude closing; the other Options are not read.
    const reasons: OptionalityReason[] = [];
    if (locksIn === false) reasons.push('no_lock_in');
    if (opensOptions === true) reasons.push('opens_options');
    return { optionId, signal: false, byDoubt: false, reasons };
  }

  const reasons: OptionalityReason[] = [locksIn === true ? 'locks_in' : 'lock_in_unknown'];
  reasons.push(opensOptions === false ? 'no_new_options' : 'opens_options_unknown');

  const someOpen = others.includes('open');
  const someUnknown = others.includes('unknown');
  if (someOpen) {
    reasons.push('open_alternative');
  } else if (someUnknown) {
    reasons.push('open_alternative_unknown');
  } else {
    reasons.push('no_open_alternative');
    return { optionId, signal: false, byDoubt: false, reasons };
  }

  // Firm only when this Option is closing and another Option is declared open.
  const byDoubt = !(posture === 'closing' && someOpen);
  return { optionId, signal: true, byDoubt, reasons };
}

/**
 * Optionality Signal of each received Option (including the status quo, with no special case),
 * compared with every other Option of the input, and the list of Signals in input order. Only
 * evaluates Facts confirmed by the user. Every Option is validated before any comparison.
 */
export function classifyOptionality(facts: DilemmaFacts): OptionalityEvaluation {
  validateEnvelope(facts);

  const checkDuplicate = createDuplicateGuard();
  for (const option of facts.options) {
    validateOptionalityOption(option);
    checkDuplicate(option.optionId);
  }

  const postures = facts.options.map(postureOf);
  const options = facts.options.map((option, index) =>
    classifyOne(
      option,
      postures[index],
      postures.filter((_, other) => other !== index),
    ),
  );

  const signals: OptionalitySignal[] = options
    .filter((o) => o.signal)
    .map((o) => ({ code: 'optionality', optionId: o.optionId, byDoubt: o.byDoubt }));

  return { engineVersion: ENGINE_VERSION, options, signals };
}
