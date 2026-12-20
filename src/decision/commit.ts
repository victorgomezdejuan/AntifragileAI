/**
 * Commit of a Dilemma as a Decision (no React). From an `evaluated` Dilemma, it creates in **one**
 * transaction the `active` Decision with its Sealed Reasoning (confirmed Facts and Evaluation as
 * JSON with its `engineVersion`), its `intact` Assumptions and its Blind Review scheduled for
 * day 30, and moves the Dilemma to `committed`. Two public paths share that transaction
 * (`sealDecision`): `commitCanicaDecision` (Canica only) and `commitVentanaDecision` (Ventana only,
 * with the `commit-ventana-gate` gate: bounded L_max in the confirmed Facts of the chosen Option,
 * L_max text, Pre-mortem and Containment Plan). If the chosen Option has a Barbell Signal in the
 * recalculated Evaluation, both paths seal the optional Barbell structure
 * (`decision-barbell-structure`: safe part and convex bet, both or neither). Before validating,
 * all free text goes through the crisis gate of `src/safety`. Neither path seals a chosen Option
 * whose confirmed Facts do not say `ruinRisk === false` (`commit-ruin-block`, `validateRuinGate`). Only
 * the Canica path seals the optional Experiment (`canica-experiment-framing`: what the user wants to
 * learn, cost cap and stop rule, all three or none); the Ventana path rejects it. Works offline and
 * never logs user content.
 */
import {
  createAssumptionRepository,
  createBlindReviewRepository,
  createDecisionRepository,
  createDilemmaRepository,
  createOptionRepository,
  withTransaction,
  type AssumptionWeight,
  type DilemmaRecord,
  type OptionRecord,
  type SqlDatabase,
} from '@/db';
import { evaluate, type Boundedness, type Evaluation, type DilemmaFacts, type ReversibilityClass } from '@/engine';
import { isLlmCrisisFlagged, loadConfirmedFacts, loadFactsForm } from '@/intake';
import { DAY_MS, type Clock } from '@/lib/clock';
import { CrisisSignalError, hasCrisisSignal } from '@/safety';

import { CommitValidationError, DecisionNotCommittableError, type CommitValidationCode } from './errors';

/** Fixed Blind Review horizon in the MVP (60/90 days are out of scope). */
export const REVIEW_HORIZON_DAYS = 30;

/** Form limits (source of truth for the UI and the service). Lengths after `trim`. */
export const COMMIT_LIMITS = {
  criterion: 300,
  assumption: 200,
  minAssumptions: 2,
  maxAssumptions: 4,
  minConfidence: 0,
  maxConfidence: 100,
  /** Ventana gate (D3, D4 of `commit-ventana-gate`); 200 = `FACTS_LIMITS.textMax`. */
  lMax: 200,
  preMortem: 600,
  containmentPlan: 600,
  /** Optional Barbell structure (D2 of `decision-barbell-structure`). */
  barbellSafe: 300,
  barbellBet: 300,
  /** Optional Experiment of a Canica (D2 of `canica-experiment-framing`). */
  experimentLearning: 300,
  experimentCostCap: 200,
  experimentStopRule: 300,
} as const;

export interface CommitAssumptionInput {
  text: string;
  weight: AssumptionWeight;
}

/** Barbell structure of the Decision (D3): safe part (~90) and convex bet (~10), free text. */
export interface CommitBarbellInput {
  safe: string;
  bet: string;
}

/**
 * Experiment framing of a Canica (D3 of `canica-experiment-framing`): what the user wants to learn,
 * the most they will spend on the test and when they stop. Free text, all three or none.
 */
export interface CommitExperimentInput {
  learning: string;
  costCap: string;
  stopRule: string;
}

export interface CommitInput {
  /** `null` = not chosen. */
  chosenOptionId: number | null;
  successCriterion: string;
  /** User's Initial Confidence (integer 0–100); `null` = not typed (there is no default value). */
  initialConfidence: number | null;
  assumptions: readonly CommitAssumptionInput[];
  /**
   * Optional Barbell structure (D3): only if the chosen Option has a Barbell Signal. Absent, `null`
   * or with both parts empty = no Barbell (`NULL`/`NULL`).
   */
  barbell?: CommitBarbellInput | null;
  /**
   * Optional Experiment (D3 of `canica-experiment-framing`): only accepted by the Canica path. Absent,
   * `null` or with the three parts empty = no Experiment (`NULL`×3).
   */
  experiment?: CommitExperimentInput | null;
}

/** Commit input for a Ventana: the Canica input plus the gate (D3, D4, D6). */
export interface VentanaCommitInput extends CommitInput {
  /** Declared L_max of the chosen Option (the UI prefills it with the text from its Facts). */
  lMax: string;
  preMortem: string;
  containmentPlan: string;
}

/** L_max boundedness of an Option per the confirmed Facts (what will be sealed). */
export interface CommitOptionLMax {
  id: number;
  lMaxBoundedness: Boundedness | null;
}

/** Ruin risk of an Option per the confirmed Facts (what will be sealed; `commit-ruin-block`). */
export interface CommitOptionRuin {
  id: number;
  ruinRisk: boolean | null;
}

/**
 * Ruin gate of both commit paths (D1, D2 of `commit-ruin-block`): the chosen Option is committable
 * only if its confirmed Facts say `ruinRisk === false`; `true` → `ruin_risk`, "I don't know"
 * (`null`) → `ruin_risk_unknown` (when in doubt, block). Returns `null` with no chosen Option or an
 * id not in the list, so `option_missing`/`option_not_in_dilemma` are still reported by the path
 * validators. Pure.
 */
export function validateRuinGate(
  options: readonly CommitOptionRuin[],
  chosenOptionId: number | null,
): { code: CommitValidationCode } | null {
  if (chosenOptionId === null || chosenOptionId === undefined) return null;
  const chosen = options.find((option) => option.id === chosenOptionId);
  if (!chosen) return null;
  if (chosen.ruinRisk === true) return { code: 'ruin_risk' };
  if (chosen.ruinRisk !== false) return { code: 'ruin_risk_unknown' };
  return null;
}

const ruinOptions = (facts: DilemmaFacts): CommitOptionRuin[] =>
  facts.options.map((option) => ({ id: option.optionId, ruinRisk: option.ruinRisk }));

const trimmed = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/**
 * `true` if any non-empty free text of the commit (Criterion, Assumptions, Barbell parts, Experiment
 * parts and, for a Ventana, L_max, Pre-mortem and Containment Plan) has a crisis signal (D7; D4 of
 * `decision-barbell-structure`; D4 of `canica-experiment-framing`). Pure; never returns the fragment.
 */
export function commitTextsHaveCrisisSignal(input: CommitInput | VentanaCommitInput): boolean {
  const ventana = input as Partial<VentanaCommitInput>;
  const assumptions = Array.isArray(input.assumptions) ? input.assumptions : [];
  const texts = [
    input.successCriterion,
    ...assumptions.map((assumption) => assumption.text),
    ventana.lMax,
    ventana.preMortem,
    ventana.containmentPlan,
    input.barbell?.safe,
    input.barbell?.bet,
    input.experiment?.learning,
    input.experiment?.costCap,
    input.experiment?.stopRule,
  ]
    .map(trimmed)
    .filter((text) => text.length > 0);
  return hasCrisisSignal(texts);
}

/**
 * Confidence field text -> integer 0–100, or `null` if it is empty or invalid. Digits only
 * (no sign, decimals or inner spaces), at most 3 and ≤ 100. Pure.
 */
export function parseConfidence(text: string): number | null {
  const value = text.trim();
  if (!/^\d{1,3}$/.test(value)) return null;
  const parsed = Number(value);
  return parsed <= COMMIT_LIMITS.maxConfidence ? parsed : null;
}

/**
 * Validates the commit input against the Dilemma's Options. Returns the first error (with the
 * Assumption position if applicable) or `null`. Pure.
 */
export function validateCommitInput(
  optionIds: readonly number[],
  input: CommitInput,
): { code: CommitValidationCode; index?: number } | null {
  if (input.chosenOptionId === null || input.chosenOptionId === undefined) return { code: 'option_missing' };
  if (!optionIds.includes(input.chosenOptionId)) return { code: 'option_not_in_dilemma' };

  const criterion = typeof input.successCriterion === 'string' ? input.successCriterion.trim() : '';
  if (criterion.length === 0) return { code: 'criterion_empty' };
  if (criterion.length > COMMIT_LIMITS.criterion) return { code: 'criterion_too_long' };

  const confidence = input.initialConfidence;
  if (confidence === null || confidence === undefined) return { code: 'confidence_missing' };
  if (
    !Number.isInteger(confidence) ||
    confidence < COMMIT_LIMITS.minConfidence ||
    confidence > COMMIT_LIMITS.maxConfidence
  ) {
    return { code: 'confidence_invalid' };
  }

  const assumptions = Array.isArray(input.assumptions) ? input.assumptions : [];
  if (assumptions.length < COMMIT_LIMITS.minAssumptions || assumptions.length > COMMIT_LIMITS.maxAssumptions) {
    return { code: 'assumptions_count' };
  }
  for (const [index, assumption] of assumptions.entries()) {
    const text = typeof assumption.text === 'string' ? assumption.text.trim() : '';
    if (text.length === 0) return { code: 'assumption_empty', index };
    if (text.length > COMMIT_LIMITS.assumption) return { code: 'assumption_too_long', index };
  }
  if (!assumptions.some((assumption) => assumption.weight === 'key')) return { code: 'assumption_key_missing' };
  return null;
}

/**
 * Validates the commit input of a Ventana (D5, on-screen order): Option → bounded L_max in the
 * chosen Option's Facts → L_max text → Pre-mortem → Containment Plan and, afterwards, what is
 * shared with Canica (`validateCommitInput`, without changing its contract). Returns the first
 * error or `null`. Pure.
 */
export function validateVentanaCommitInput(
  options: readonly CommitOptionLMax[],
  input: VentanaCommitInput,
): { code: CommitValidationCode; index?: number } | null {
  if (input.chosenOptionId === null || input.chosenOptionId === undefined) return { code: 'option_missing' };
  const chosen = options.find((option) => option.id === input.chosenOptionId);
  if (!chosen) return { code: 'option_not_in_dilemma' };

  // "I don't know" does not count as bounded: when in doubt, it is blocked (D2).
  if (chosen.lMaxBoundedness === 'unbounded') return { code: 'l_max_not_bounded' };
  if (chosen.lMaxBoundedness !== 'bounded') return { code: 'l_max_unknown' };

  const lMax = trimmed(input.lMax);
  if (lMax.length === 0) return { code: 'l_max_empty' };
  if (lMax.length > COMMIT_LIMITS.lMax) return { code: 'l_max_too_long' };

  const preMortem = trimmed(input.preMortem);
  if (preMortem.length === 0) return { code: 'pre_mortem_empty' };
  if (preMortem.length > COMMIT_LIMITS.preMortem) return { code: 'pre_mortem_too_long' };

  const containment = trimmed(input.containmentPlan);
  if (containment.length === 0) return { code: 'containment_empty' };
  if (containment.length > COMMIT_LIMITS.containmentPlan) return { code: 'containment_too_long' };

  return validateCommitInput(
    options.map((option) => option.id),
    input,
  );
}

/**
 * Validates the optional Barbell structure (D2, D3 of `decision-barbell-structure`) after the
 * common or Ventana validation (the chosen Option is already valid). Without `barbell` or with both
 * parts empty after `trim`: `null` (no Barbell). With content: the chosen Option must be in
 * `signaledOptionIds` (`barbell_not_signaled`), both parts filled in (`barbell_incomplete`) and
 * within the limit. Pure.
 */
export function validateBarbellInput(
  signaledOptionIds: readonly number[],
  input: Pick<CommitInput, 'chosenOptionId' | 'barbell'>,
): { code: CommitValidationCode } | null {
  const safe = trimmed(input.barbell?.safe);
  const bet = trimmed(input.barbell?.bet);
  if (safe.length === 0 && bet.length === 0) return null;
  if (input.chosenOptionId === null || !signaledOptionIds.includes(input.chosenOptionId)) {
    return { code: 'barbell_not_signaled' };
  }
  if (safe.length === 0 || bet.length === 0) return { code: 'barbell_incomplete' };
  if (safe.length > COMMIT_LIMITS.barbellSafe) return { code: 'barbell_safe_too_long' };
  if (bet.length > COMMIT_LIMITS.barbellBet) return { code: 'barbell_bet_too_long' };
  return null;
}

/** Barbell parts to seal, already validated: trimmed, or `null`/`null` if there are none (never `''`). */
function barbellToSeal(input: CommitInput): { barbellSafe: string | null; barbellBet: string | null } {
  const safe = trimmed(input.barbell?.safe);
  const bet = trimmed(input.barbell?.bet);
  return safe.length > 0 && bet.length > 0
    ? { barbellSafe: safe, barbellBet: bet }
    : { barbellSafe: null, barbellBet: null };
}

/**
 * Validates the optional Experiment (D2, D3 of `canica-experiment-framing`) after the Barbell. Without
 * `experiment` or with the three parts empty after `trim`: `null` (no Experiment). With content: the
 * sealed class must be Canica (`experiment_not_canica`), all three parts filled in
 * (`experiment_incomplete`) and within their limits. Pure.
 */
export function validateExperimentInput(
  reversibilityClass: ReversibilityClass,
  input: Pick<CommitInput, 'experiment'>,
): { code: CommitValidationCode } | null {
  const learning = trimmed(input.experiment?.learning);
  const costCap = trimmed(input.experiment?.costCap);
  const stopRule = trimmed(input.experiment?.stopRule);
  if (learning.length === 0 && costCap.length === 0 && stopRule.length === 0) return null;
  if (reversibilityClass !== 'canica') return { code: 'experiment_not_canica' };
  if (learning.length === 0 || costCap.length === 0 || stopRule.length === 0) {
    return { code: 'experiment_incomplete' };
  }
  if (learning.length > COMMIT_LIMITS.experimentLearning) return { code: 'experiment_learning_too_long' };
  if (costCap.length > COMMIT_LIMITS.experimentCostCap) return { code: 'experiment_cost_cap_too_long' };
  if (stopRule.length > COMMIT_LIMITS.experimentStopRule) return { code: 'experiment_stop_rule_too_long' };
  return null;
}

/** Experiment parts to seal, already validated: trimmed, or `null`×3 if there is none (never `''`). */
function experimentToSeal(input: CommitInput): { experiment: CommitExperimentInput | null } {
  const learning = trimmed(input.experiment?.learning);
  const costCap = trimmed(input.experiment?.costCap);
  const stopRule = trimmed(input.experiment?.stopRule);
  return learning.length > 0 && costCap.length > 0 && stopRule.length > 0
    ? { experiment: { learning, costCap, stopRule } }
    : { experiment: null };
}

/** Ids of the Options with a Barbell Signal (firm or by doubt) in an Evaluation (D1). */
const barbellSignaledIds = (evaluation: Evaluation): number[] =>
  evaluation.barbell.signals.map((signal) => signal.optionId);

export interface CommitForm {
  dilemma: DilemmaRecord;
  /** Own Options by `position` and the status quo last. */
  options: OptionRecord[];
  /** Dilemma class per the recalculated Evaluation (D1): decides whether the Ventana gate applies. */
  dilemmaClass: ReversibilityClass;
  /** L_max from the confirmed Facts by Option id (only for the gate UI; nothing is shown after committing). */
  lMaxByOption: Record<number, { boundedness: Boundedness | null; text: string }>;
  /**
   * Options with a Barbell Signal in the recalculated Evaluation (D6 of `decision-barbell-structure`):
   * the Barbell section is only offered if the chosen Option is here; `byDoubt` changes the copy.
   */
  barbellSignalByOption: Record<number, { byDoubt: boolean }>;
  /** Ruin risk from the confirmed Facts by Option id (only for the Ruin gate UI, `commit-ruin-block`). */
  ruinRiskByOption: Record<number, boolean | null>;
}

// Reads do not use the clock; the repositories ask for it in their constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

const formOrder = (options: readonly OptionRecord[]): OptionRecord[] => [
  ...options.filter((option) => !option.isStatusQuo),
  ...options.filter((option) => option.isStatusQuo),
];

interface CommittableState {
  dilemma: DilemmaRecord;
  factsConfirmedAt: number;
  facts: DilemmaFacts;
  evaluation: Evaluation;
  dilemmaClass: ReversibilityClass;
}

/**
 * Reads the Dilemma and its confirmed Facts and recalculates the Evaluation. Throws if it cannot be
 * committed; returns the class and each public path checks its own (D6).
 */
async function loadCommittable(db: SqlDatabase, dilemmaId: number): Promise<CommittableState> {
  const dilemma = await createDilemmaRepository(db, READ_ONLY_CLOCK).getById(dilemmaId);
  if (!dilemma || dilemma.status !== 'evaluated' || dilemma.factsConfirmedAt === null) {
    throw new DecisionNotCommittableError(dilemmaId, 'not_evaluated');
  }
  const facts = await loadConfirmedFacts(db, dilemmaId);
  if (!facts) throw new DecisionNotCommittableError(dilemmaId, 'not_evaluated');
  const evaluation = evaluate(facts);
  // Canica Dilemma = all its Options Canica; with any Ventana the Dilemma is Ventana (R1, D1).
  return {
    dilemma,
    factsConfirmedAt: dilemma.factsConfirmedAt,
    facts,
    evaluation,
    dilemmaClass: evaluation.reversibility.class,
  };
}

/**
 * `true` if the LLM flagged the Dilemma's current content (`persist-llm-crisis-flag`, D4): the flag
 * survives restarts and may have been written while the Facts were being confirmed by hand (race).
 */
async function hasLlmCrisisFlag(db: SqlDatabase, dilemmaId: number): Promise<boolean> {
  const form = await loadFactsForm(db, dilemmaId);
  return form !== null && (await isLlmCrisisFlagged(db, form));
}

/**
 * Loads the commit form (Canica or Ventana): `null` if the Dilemma does not exist, is not
 * `evaluated` or its Facts are not confirmed or complete.
 */
export async function loadCommitForm(db: SqlDatabase, dilemmaId: number): Promise<CommitForm | null> {
  try {
    const { dilemma, facts, evaluation, dilemmaClass } = await loadCommittable(db, dilemmaId);
    const options = formOrder(await createOptionRepository(db, READ_ONLY_CLOCK).listByDilemma(dilemmaId));
    const lMaxByOption: CommitForm['lMaxByOption'] = {};
    for (const option of facts.options) {
      lMaxByOption[option.optionId] = { boundedness: option.lMax.boundedness, text: option.lMax.text.trim() };
    }
    const barbellSignalByOption: CommitForm['barbellSignalByOption'] = {};
    for (const signal of evaluation.barbell.signals) {
      barbellSignalByOption[signal.optionId] = { byDoubt: signal.byDoubt };
    }
    const ruinRiskByOption: CommitForm['ruinRiskByOption'] = {};
    for (const option of facts.options) ruinRiskByOption[option.optionId] = option.ruinRisk;
    return { dilemma, options, dilemmaClass, lMaxByOption, barbellSignalByOption, ruinRiskByOption };
  } catch (error) {
    if (error instanceof DecisionNotCommittableError) return null;
    throw error;
  }
}

interface SealParams {
  dilemmaId: number;
  factsConfirmedAt: number;
  facts: DilemmaFacts;
  evaluation: Evaluation;
  reversibilityClass: ReversibilityClass;
  chosenOptionId: number;
  successCriterion: string;
  initialConfidence: number;
  assumptions: readonly CommitAssumptionInput[];
  lMax: string;
  preMortem: string | null;
  containmentPlan: string | null;
  /** Both or neither (table CHECK); never `''`. */
  barbellSafe: string | null;
  barbellBet: string | null;
  /** All three parts or `null` (DB trigger); never `''`; only for a Canica. */
  experiment: CommitExperimentInput | null;
}

/**
 * Shared core (D6): in a single transaction, `markCommitted` (status and `facts_confirmed_at` in the
 * `WHERE`, first), Decision, Assumptions and Blind Review (`scheduled_for = committed_at + 30 days`
 * in fixed ms). Receives already validated input.
 */
function sealDecision(db: SqlDatabase, clock: Clock, params: SealParams): Promise<{ decisionId: number }> {
  const { dilemmaId } = params;
  const dilemmas = createDilemmaRepository(db, clock);
  const decisions = createDecisionRepository(db, clock);
  const assumptions = createAssumptionRepository(db, clock);
  const reviews = createBlindReviewRepository(db, clock);
  return withTransaction(db, async () => {
    // Status and confirmation are checked in the UPDATE itself before creating anything.
    const marked = await dilemmas.markCommitted(dilemmaId, params.factsConfirmedAt);
    if (!marked) throw new DecisionNotCommittableError(dilemmaId, 'not_evaluated');
    const decision = await decisions.create({
      dilemmaId,
      chosenOptionId: params.chosenOptionId,
      reversibilityClass: params.reversibilityClass,
      successCriterion: params.successCriterion,
      initialConfidence: params.initialConfidence,
      lMax: params.lMax,
      preMortem: params.preMortem,
      containmentPlan: params.containmentPlan,
      barbellSafe: params.barbellSafe,
      barbellBet: params.barbellBet,
      experiment: params.experiment,
      sealedFacts: params.facts,
      sealedEvaluation: params.evaluation,
      engineVersion: params.evaluation.engineVersion,
    });
    for (const [position, assumption] of params.assumptions.entries()) {
      await assumptions.create({
        decisionId: decision.id,
        position,
        text: assumption.text.trim(),
        weight: assumption.weight,
        state: 'intact',
      });
    }
    await reviews.create({
      decisionId: decision.id,
      scheduledFor: decision.committedAt + REVIEW_HORIZON_DAYS * DAY_MS,
    });
    return { decisionId: decision.id };
  });
}

/**
 * Commits a Canica. Order: `evaluated` Dilemma → confirmed Facts → `evaluate()` → Canica class →
 * persisted LLM crisis flag (`persist-llm-crisis-flag`) → crisis gate (D7 of `commit-ventana-gate`) → Ruin gate
 * (`commit-ruin-block`; unreachable today under R1, wired as defense in depth) → validation → Barbell (with the Signal from the
 * recalculated Evaluation, never from the UI) → Experiment (`canica-experiment-framing`) → `sealDecision`. Throws
 * `DecisionNotCommittableError`, `CrisisSignalError` or `CommitValidationError`; in all those cases
 * it writes nothing.
 */
export async function commitCanicaDecision(
  db: SqlDatabase,
  clock: Clock,
  dilemmaId: number,
  input: CommitInput,
): Promise<{ decisionId: number }> {
  const { factsConfirmedAt, facts, evaluation, dilemmaClass } = await loadCommittable(db, dilemmaId);
  // The service does not trust the UI: a Ventana is only committed through its gate.
  if (dilemmaClass !== 'canica') throw new DecisionNotCommittableError(dilemmaId, 'not_canica');
  if (await hasLlmCrisisFlag(db, dilemmaId)) throw new CrisisSignalError('llm');
  if (commitTextsHaveCrisisSignal(input)) throw new CrisisSignalError('local');
  const ruin = validateRuinGate(ruinOptions(facts), input.chosenOptionId);
  if (ruin) throw new CommitValidationError(ruin.code);
  const optionIds = facts.options.map((option) => option.optionId);
  const invalid = validateCommitInput(optionIds, input);
  if (invalid) throw new CommitValidationError(invalid.code, invalid.index);
  const invalidBarbell = validateBarbellInput(barbellSignaledIds(evaluation), input);
  if (invalidBarbell) throw new CommitValidationError(invalidBarbell.code);
  const invalidExperiment = validateExperimentInput('canica', input);
  if (invalidExperiment) throw new CommitValidationError(invalidExperiment.code);
  const chosenOptionId = input.chosenOptionId as number;
  const chosen = facts.options.find((option) => option.optionId === chosenOptionId)!;
  return sealDecision(db, clock, {
    dilemmaId,
    factsConfirmedAt,
    facts,
    evaluation,
    reversibilityClass: 'canica',
    chosenOptionId,
    successCriterion: input.successCriterion.trim(),
    initialConfidence: input.initialConfidence as number,
    assumptions: input.assumptions,
    lMax: chosen.lMax.text.trim(),
    preMortem: null,
    containmentPlan: null,
    ...barbellToSeal(input),
    ...experimentToSeal(input),
  });
}

/**
 * Commits a Ventana (`commit-ventana-gate`). Order: `evaluated` Dilemma → confirmed Facts →
 * `evaluate()` → Ventana class (D1) → persisted LLM crisis flag → crisis gate (D7) → Ruin gate (`commit-ruin-block`) →
 * Ventana gate and common validation (D5) →
 * Barbell → Experiment (always rejected: `experiment_not_canica`) → `sealDecision`. L_max boundedness comes from the confirmed Facts being sealed (D2),
 * never from the UI. Throws `DecisionNotCommittableError`, `CrisisSignalError` or
 * `CommitValidationError`; in all those cases it writes nothing.
 */
export async function commitVentanaDecision(
  db: SqlDatabase,
  clock: Clock,
  dilemmaId: number,
  input: VentanaCommitInput,
): Promise<{ decisionId: number }> {
  const { factsConfirmedAt, facts, evaluation, dilemmaClass } = await loadCommittable(db, dilemmaId);
  if (dilemmaClass !== 'ventana') throw new DecisionNotCommittableError(dilemmaId, 'not_ventana');
  if (await hasLlmCrisisFlag(db, dilemmaId)) throw new CrisisSignalError('llm');
  if (commitTextsHaveCrisisSignal(input)) throw new CrisisSignalError('local');
  const ruin = validateRuinGate(ruinOptions(facts), input.chosenOptionId);
  if (ruin) throw new CommitValidationError(ruin.code);
  const invalid = validateVentanaCommitInput(
    facts.options.map((option) => ({ id: option.optionId, lMaxBoundedness: option.lMax.boundedness })),
    input,
  );
  if (invalid) throw new CommitValidationError(invalid.code, invalid.index);
  const invalidBarbell = validateBarbellInput(barbellSignaledIds(evaluation), input);
  if (invalidBarbell) throw new CommitValidationError(invalidBarbell.code);
  // The service does not trust the UI: the Experiment is only sealed on a Canica (D3, D5).
  const invalidExperiment = validateExperimentInput('ventana', input);
  if (invalidExperiment) throw new CommitValidationError(invalidExperiment.code);
  return sealDecision(db, clock, {
    dilemmaId,
    factsConfirmedAt,
    facts,
    evaluation,
    reversibilityClass: 'ventana',
    chosenOptionId: input.chosenOptionId as number,
    successCriterion: input.successCriterion.trim(),
    initialConfidence: input.initialConfidence as number,
    assumptions: input.assumptions,
    lMax: input.lMax.trim(),
    preMortem: input.preMortem.trim(),
    containmentPlan: input.containmentPlan.trim(),
    ...barbellToSeal(input),
    experiment: null,
  });
}
