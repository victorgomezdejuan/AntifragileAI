/**
 * Evaluation service (no React): reads the confirmed Facts of an `evaluated` Dilemma, runs the
 * Heuristic Engine (`evaluate`, R1–R7) and prepares the view with the presentation priority (D4
 * of `evaluation-screen`). The Evaluation is not persisted: it is recomputed with the current
 * `ENGINE_VERSION` every time (D2); the sealed copy is made when the Decision is committed. Works
 * offline and never logs user content.
 */
import {
  createDilemmaRepository,
  createOptionRepository,
  type DilemmaRecord,
  type OptionRecord,
  type SqlDatabase,
} from '@/db';
import {
  classifyReversibility,
  evaluate,
  type AsymmetryProfile,
  type AsymmetryReason,
  type Evaluation,
  type ReversibilityClass,
  type ReversibilityReason,
} from '@/engine';
import type { Clock } from '@/lib/clock';

import { loadConfirmedFacts } from './facts';

/** Heuristic Signal codes in rule order (R3 → R8). */
export const SIGNAL_CODES = [
  'barbell',
  'via_negativa',
  'lindy',
  'skin_in_the_game',
  'optionality',
  'iatrogenics',
] as const;
export type SignalCode = (typeof SIGNAL_CODES)[number];

/**
 * i18n keys for the R1 and R2 reasons (D6). Exhaustive `Record`: a new Engine code breaks the
 * typecheck until it has its key in `es.ts` and `en.ts`.
 */
export const REVERSIBILITY_REASON_KEYS: {
  readonly [R in ReversibilityReason]: `evaluation.reasons.reversibility.${R}`;
} = {
  irreversible: 'evaluation.reasons.reversibility.irreversible',
  ruin_risk: 'evaluation.reasons.reversibility.ruin_risk',
  reversal_cost_high: 'evaluation.reasons.reversibility.reversal_cost_high',
  reversibility_unknown: 'evaluation.reasons.reversibility.reversibility_unknown',
  ruin_risk_unknown: 'evaluation.reasons.reversibility.ruin_risk_unknown',
  reversal_cost_unknown: 'evaluation.reasons.reversibility.reversal_cost_unknown',
  reversible: 'evaluation.reasons.reversibility.reversible',
  partially_reversible: 'evaluation.reasons.reversibility.partially_reversible',
  reversal_cost_low: 'evaluation.reasons.reversibility.reversal_cost_low',
  reversal_cost_medium: 'evaluation.reasons.reversibility.reversal_cost_medium',
  no_ruin_risk: 'evaluation.reasons.reversibility.no_ruin_risk',
};

export const ASYMMETRY_REASON_KEYS: {
  readonly [R in AsymmetryReason]: `evaluation.reasons.asymmetry.${R}`;
} = {
  ruin_risk: 'evaluation.reasons.asymmetry.ruin_risk',
  l_max_unbounded: 'evaluation.reasons.asymmetry.l_max_unbounded',
  ruin_risk_unknown: 'evaluation.reasons.asymmetry.ruin_risk_unknown',
  l_max_unknown: 'evaluation.reasons.asymmetry.l_max_unknown',
  no_ruin_risk: 'evaluation.reasons.asymmetry.no_ruin_risk',
  l_max_bounded: 'evaluation.reasons.asymmetry.l_max_bounded',
  harm_accelerates: 'evaluation.reasons.asymmetry.harm_accelerates',
  harm_acceleration_unknown: 'evaluation.reasons.asymmetry.harm_acceleration_unknown',
  harm_not_accelerating: 'evaluation.reasons.asymmetry.harm_not_accelerating',
  l_max_magnitude_low: 'evaluation.reasons.asymmetry.l_max_magnitude_low',
  l_max_magnitude_medium: 'evaluation.reasons.asymmetry.l_max_magnitude_medium',
  l_max_magnitude_high: 'evaluation.reasons.asymmetry.l_max_magnitude_high',
  l_max_magnitude_unknown: 'evaluation.reasons.asymmetry.l_max_magnitude_unknown',
  upside_open: 'evaluation.reasons.asymmetry.upside_open',
  upside_bounded: 'evaluation.reasons.asymmetry.upside_bounded',
  upside_unknown: 'evaluation.reasons.asymmetry.upside_unknown',
  upside_much_larger: 'evaluation.reasons.asymmetry.upside_much_larger',
  upside_not_much_larger: 'evaluation.reasons.asymmetry.upside_not_much_larger',
  upside_magnitude_unknown: 'evaluation.reasons.asymmetry.upside_magnitude_unknown',
  gains_from_variability: 'evaluation.reasons.asymmetry.gains_from_variability',
  no_gains_from_variability: 'evaluation.reasons.asymmetry.no_gains_from_variability',
  gains_from_variability_unknown: 'evaluation.reasons.asymmetry.gains_from_variability_unknown',
};

export interface EvaluationSignalView {
  readonly code: SignalCode;
  readonly byDoubt: boolean;
}

export interface EvaluationWarningView {
  readonly code: 'concave_profile';
  readonly optionId: number;
  readonly byDoubt: boolean;
}

export interface EvaluationOptionView {
  readonly optionId: number;
  readonly class: ReversibilityClass;
  readonly classByDoubt: boolean;
  readonly reversibilityReasons: readonly ReversibilityReason[];
  readonly profile: AsymmetryProfile;
  readonly profileByDoubt: boolean;
  readonly asymmetryReasons: readonly AsymmetryReason[];
  /** Firm ones first, then by-doubt ones; within each group, R3 → R6. */
  readonly signals: readonly EvaluationSignalView[];
}

/** Evaluation view in presentation order (D4): class, Warnings, per-Option cards. */
export interface EvaluationView {
  readonly dilemmaClass: ReversibilityClass;
  readonly dilemmaByDoubt: boolean;
  /** One concave Warning per concave Option, in Option order; shown before the Signals. */
  readonly warnings: readonly EvaluationWarningView[];
  /** Same order as `options` (user Options by `position`, status quo last). */
  readonly options: readonly EvaluationOptionView[];
}

const byOption = <T extends { readonly optionId: number }>(items: readonly T[], optionId: number): T => {
  const found = items.find((item) => item.optionId === optionId);
  if (!found) throw new Error(`evaluation_option_missing: ${optionId}`);
  return found;
};

/**
 * Builds the view of an Evaluation (pure). `options` sets the presentation order; each one must
 * be in the Evaluation.
 */
export function buildEvaluationView(
  evaluation: Evaluation,
  options: readonly Pick<OptionRecord, 'id'>[],
): EvaluationView {
  const signalSources = {
    barbell: evaluation.barbell.signals,
    via_negativa: evaluation.viaNegativa.signals,
    lindy: evaluation.lindy.signals,
    skin_in_the_game: evaluation.skinInTheGame.signals,
    optionality: evaluation.optionality.signals,
    iatrogenics: evaluation.iatrogenics.signals,
  } as const;

  const optionViews = options.map(({ id }): EvaluationOptionView => {
    const reversibility = byOption(evaluation.reversibility.options, id);
    const asymmetry = byOption(evaluation.asymmetry.options, id);
    const signals: EvaluationSignalView[] = SIGNAL_CODES.flatMap((code) =>
      signalSources[code].filter((signal) => signal.optionId === id).map((signal) => ({ code, byDoubt: signal.byDoubt })),
    );
    return {
      optionId: id,
      class: reversibility.class,
      classByDoubt: reversibility.byDoubt,
      reversibilityReasons: reversibility.reasons,
      profile: asymmetry.profile,
      profileByDoubt: asymmetry.byDoubt,
      asymmetryReasons: asymmetry.reasons,
      signals: [...signals.filter((s) => !s.byDoubt), ...signals.filter((s) => s.byDoubt)],
    };
  });

  const warnings: EvaluationWarningView[] = options.flatMap(({ id }) =>
    evaluation.asymmetry.warnings
      .filter((warning) => warning.optionId === id)
      .map((warning) => ({ code: warning.code, optionId: id, byDoubt: warning.byDoubt })),
  );

  return {
    dilemmaClass: evaluation.reversibility.class,
    dilemmaByDoubt: evaluation.reversibility.byDoubt,
    warnings,
    options: optionViews,
  };
}

export interface LoadedEvaluation {
  dilemma: DilemmaRecord;
  /** Evaluated Options: the user's by `position`, with the status quo last if it was compared. */
  options: OptionRecord[];
  /** The status quo has confirmed Facts (they are optional, `guided-dilemma-flow`). */
  statusQuoCompared: boolean;
  evaluation: Evaluation;
  view: EvaluationView;
}

// Reads do not use the clock; the repositories require one in their constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

const formOrder = (options: readonly OptionRecord[]): OptionRecord[] => [
  ...options.filter((option) => !option.isStatusQuo),
  ...options.filter((option) => option.isStatusQuo),
];

/**
 * Loads and computes a Dilemma's Evaluation. `null` if it does not exist, is not `evaluated` or its
 * confirmed Facts are incomplete. May throw `EngineInputError` if the stored Facts are invalid
 * (the error carries only codes).
 */
export async function loadEvaluation(db: SqlDatabase, dilemmaId: number): Promise<LoadedEvaluation | null> {
  const dilemma = await createDilemmaRepository(db, READ_ONLY_CLOCK).getById(dilemmaId);
  if (!dilemma || dilemma.status !== 'evaluated') return null;
  const facts = await loadConfirmedFacts(db, dilemmaId);
  if (!facts) return null;
  const evaluated = new Set(facts.options.map((option) => option.optionId));
  const options = formOrder(await createOptionRepository(db, READ_ONLY_CLOCK).listByDilemma(dilemmaId)).filter((option) =>
    evaluated.has(option.id),
  );
  const statusQuoCompared = options.some((option) => option.isStatusQuo);
  const evaluation = evaluate(facts);
  return { dilemma, options, statusQuoCompared, evaluation, view: buildEvaluationView(evaluation, options) };
}

export interface EvaluatedSummary {
  id: number;
  text: string;
  /** `null` if the Facts cannot be read (inconsistent state). */
  dilemmaClass: ReversibilityClass | null;
  updatedAt: number;
}

/** `evaluated` Dilemmas for Intake, from most recently modified to oldest, with their class. */
export async function listEvaluated(db: SqlDatabase): Promise<EvaluatedSummary[]> {
  const dilemmas = await createDilemmaRepository(db, READ_ONLY_CLOCK).listByStatus('evaluated');
  const summaries: EvaluatedSummary[] = [];
  for (const dilemma of dilemmas) {
    const facts = await loadConfirmedFacts(db, dilemma.id);
    let dilemmaClass: ReversibilityClass | null = null;
    if (facts) {
      try {
        dilemmaClass = classifyReversibility(facts).class;
      } catch {
        // Invalid stored Facts: listed without a class (nothing is logged).
      }
    }
    summaries.push({ id: dilemma.id, text: dilemma.text, dilemmaClass, updatedAt: dilemma.updatedAt });
  }
  return summaries;
}
