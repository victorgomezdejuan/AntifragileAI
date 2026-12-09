/**
 * Servicio de Evaluación (sin React): lee los Hechos confirmados de un Dilema `evaluated`, ejecuta
 * el Motor Heurístico (`evaluate`, R1–R6) y prepara la vista con la prioridad de presentación (D4
 * de `evaluation-screen`). La Evaluación no se persiste: se recalcula con el `ENGINE_VERSION`
 * actual cada vez (D2); la copia sellada la hará el compromiso de la Decisión. Funciona sin
 * conexión y nunca registra contenido del usuario.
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

/** Códigos de las Señales Heurísticas en orden de regla (R3 → R6). */
export const SIGNAL_CODES = ['barbell', 'via_negativa', 'lindy', 'skin_in_the_game'] as const;
export type SignalCode = (typeof SIGNAL_CODES)[number];

/**
 * Claves i18n de los motivos de R1 y R2 (D6). `Record` exhaustivo: un código nuevo del Motor rompe
 * el typecheck hasta que tenga su clave en `es.ts` y `en.ts`.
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
  upside_open: 'evaluation.reasons.asymmetry.upside_open',
  upside_bounded: 'evaluation.reasons.asymmetry.upside_bounded',
  upside_unknown: 'evaluation.reasons.asymmetry.upside_unknown',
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
  /** Firmes primero y después por duda; dentro de cada grupo, R3 → R6. */
  readonly signals: readonly EvaluationSignalView[];
}

/** Vista de la Evaluación en orden de presentación (D4): clase, Avisos, tarjetas por Opción. */
export interface EvaluationView {
  readonly dilemmaClass: ReversibilityClass;
  readonly dilemmaByDoubt: boolean;
  /** Un Aviso cóncavo por Opción cóncava, en el orden de las Opciones; se muestran antes de las Señales. */
  readonly warnings: readonly EvaluationWarningView[];
  /** Mismo orden que `options` (propias por `position`, statu quo al final). */
  readonly options: readonly EvaluationOptionView[];
}

const byOption = <T extends { readonly optionId: number }>(items: readonly T[], optionId: number): T => {
  const found = items.find((item) => item.optionId === optionId);
  if (!found) throw new Error(`evaluation_option_missing: ${optionId}`);
  return found;
};

/**
 * Construye la vista de una Evaluación (pura). `options` fija el orden de presentación; cada una
 * debe estar en la Evaluación.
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
  /** Propias por `position` y el statu quo al final. */
  options: OptionRecord[];
  evaluation: Evaluation;
  view: EvaluationView;
}

// Las lecturas no usan el reloj; los repositorios lo piden en su constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

const formOrder = (options: readonly OptionRecord[]): OptionRecord[] => [
  ...options.filter((option) => !option.isStatusQuo),
  ...options.filter((option) => option.isStatusQuo),
];

/**
 * Carga y calcula la Evaluación de un Dilema. `null` si no existe, no está `evaluated` o sus Hechos
 * confirmados no están completos. Puede lanzar `EngineInputError` si los Hechos guardados no son
 * válidos (el error solo lleva códigos).
 */
export async function loadEvaluation(db: SqlDatabase, dilemmaId: number): Promise<LoadedEvaluation | null> {
  const dilemma = await createDilemmaRepository(db, READ_ONLY_CLOCK).getById(dilemmaId);
  if (!dilemma || dilemma.status !== 'evaluated') return null;
  const hechos = await loadConfirmedFacts(db, dilemmaId);
  if (!hechos) return null;
  const options = formOrder(await createOptionRepository(db, READ_ONLY_CLOCK).listByDilemma(dilemmaId));
  const evaluation = evaluate(hechos);
  return { dilemma, options, evaluation, view: buildEvaluationView(evaluation, options) };
}

export interface EvaluatedSummary {
  id: number;
  text: string;
  /** `null` si los Hechos no se pueden leer (estado incoherente). */
  dilemmaClass: ReversibilityClass | null;
  updatedAt: number;
}

/** Dilemas `evaluated` para Intake, del modificado más recientemente al más antiguo, con su clase. */
export async function listEvaluated(db: SqlDatabase): Promise<EvaluatedSummary[]> {
  const dilemmas = await createDilemmaRepository(db, READ_ONLY_CLOCK).listByStatus('evaluated');
  const summaries: EvaluatedSummary[] = [];
  for (const dilemma of dilemmas) {
    const hechos = await loadConfirmedFacts(db, dilemma.id);
    let dilemmaClass: ReversibilityClass | null = null;
    if (hechos) {
      try {
        dilemmaClass = classifyReversibility(hechos).class;
      } catch {
        // Hechos guardados no válidos: se lista sin clase (sin registrar nada).
      }
    }
    summaries.push({ id: dilemma.id, text: dilemma.text, dilemmaClass, updatedAt: dilemma.updatedAt });
  }
  return summaries;
}
