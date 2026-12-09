/**
 * Compromiso de una Canica como Decisión (sin React). Desde un Dilema `evaluated` cuya Evaluación
 * recalculada es Canica, crea en **una** transacción la Decisión `active` con su Razonamiento
 * Sellado (Hechos confirmados y Evaluación en JSON con su `engineVersion`), sus Supuestos `intact`
 * y su Revisión a Ciegas programada para el día 30, y pasa el Dilema a `committed`. Una Ventana
 * no se compromete por esta vía (D1: lo hará `commit-ventana-gate` con Pre-mortem, Plan de
 * Contención y L_max acotada). Funciona sin conexión y nunca registra contenido del usuario.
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
import { evaluate, type Evaluation, type HechosExtraidos } from '@/engine';
import { loadConfirmedFacts } from '@/intake';
import { DAY_MS, type Clock } from '@/lib/clock';

import { CommitValidationError, DecisionNotCommittableError, type CommitValidationCode } from './errors';

/** Horizonte fijo de la Revisión a Ciegas en el MVP (60/90 días quedan fuera). */
export const REVIEW_HORIZON_DAYS = 30;

/** Límites del formulario (fuente de verdad para la UI y el servicio). Longitudes tras `trim`. */
export const COMMIT_LIMITS = {
  criterion: 300,
  assumption: 200,
  minAssumptions: 2,
  maxAssumptions: 4,
  minConfidence: 0,
  maxConfidence: 100,
} as const;

export interface CommitAssumptionInput {
  text: string;
  weight: AssumptionWeight;
}

export interface CommitInput {
  /** `null` = sin elegir. */
  chosenOptionId: number | null;
  successCriterion: string;
  /** Confianza Inicial del usuario (entero 0–100); `null` = sin escribir (no hay valor por defecto). */
  initialConfidence: number | null;
  assumptions: readonly CommitAssumptionInput[];
}

/**
 * Texto del campo de Confianza -> entero 0–100, o `null` si está vacío o no es válido. Solo
 * dígitos (sin signo, decimales ni espacios internos), como mucho 3 y ≤ 100. Pura.
 */
export function parseConfidence(text: string): number | null {
  const value = text.trim();
  if (!/^\d{1,3}$/.test(value)) return null;
  const parsed = Number(value);
  return parsed <= COMMIT_LIMITS.maxConfidence ? parsed : null;
}

/**
 * Valida la entrada del compromiso contra las Opciones del Dilema. Devuelve el primer error (con
 * la posición del Supuesto si aplica) o `null`. Pura.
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

export interface CommitForm {
  dilemma: DilemmaRecord;
  /** Propias por `position` y el statu quo al final. */
  options: OptionRecord[];
}

// Las lecturas no usan el reloj; los repositorios lo piden en su constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

const formOrder = (options: readonly OptionRecord[]): OptionRecord[] => [
  ...options.filter((option) => !option.isStatusQuo),
  ...options.filter((option) => option.isStatusQuo),
];

interface CommittableState {
  dilemma: DilemmaRecord;
  factsConfirmedAt: number;
  hechos: HechosExtraidos;
  evaluation: Evaluation;
}

/** Lee el Dilema, sus Hechos confirmados y recalcula la Evaluación (D1). Lanza si no es comprometible. */
async function loadCommittable(db: SqlDatabase, dilemmaId: number): Promise<CommittableState> {
  const dilemma = await createDilemmaRepository(db, READ_ONLY_CLOCK).getById(dilemmaId);
  if (!dilemma || dilemma.status !== 'evaluated' || dilemma.factsConfirmedAt === null) {
    throw new DecisionNotCommittableError(dilemmaId, 'not_evaluated');
  }
  const hechos = await loadConfirmedFacts(db, dilemmaId);
  if (!hechos) throw new DecisionNotCommittableError(dilemmaId, 'not_evaluated');
  const evaluation = evaluate(hechos);
  // Dilema Canica = todas sus Opciones Canica (R1). El servicio no se fía de la UI.
  if (evaluation.reversibility.class !== 'canica') throw new DecisionNotCommittableError(dilemmaId, 'not_canica');
  return { dilemma, factsConfirmedAt: dilemma.factsConfirmedAt, hechos, evaluation };
}

/**
 * Carga el formulario de compromiso: `null` si el Dilema no existe, no está `evaluated`, sus Hechos
 * no están confirmados o completos, o su Evaluación no es Canica.
 */
export async function loadCommitForm(db: SqlDatabase, dilemmaId: number): Promise<CommitForm | null> {
  try {
    const { dilemma } = await loadCommittable(db, dilemmaId);
    const options = formOrder(await createOptionRepository(db, READ_ONLY_CLOCK).listByDilemma(dilemmaId));
    return { dilemma, options };
  } catch (error) {
    if (error instanceof DecisionNotCommittableError) return null;
    throw error;
  }
}

/**
 * Compromete una Canica. Orden: Dilema `evaluated` → Hechos confirmados → `evaluate()` → clase
 * Canica → validación; después, en una única transacción: `markCommitted` (estado y
 * `facts_confirmed_at` en el `WHERE`, primero), Decisión, Supuestos y Revisión a Ciegas
 * (`scheduled_for = committed_at + 30 días` en ms fijos). Lanza `DecisionNotCommittableError` o
 * `CommitValidationError`; en todos los casos no escribe nada.
 */
export async function commitCanicaDecision(
  db: SqlDatabase,
  clock: Clock,
  dilemmaId: number,
  input: CommitInput,
): Promise<{ decisionId: number }> {
  const { factsConfirmedAt, hechos, evaluation } = await loadCommittable(db, dilemmaId);
  const optionIds = hechos.options.map((option) => option.optionId);
  const invalid = validateCommitInput(optionIds, input);
  if (invalid) throw new CommitValidationError(invalid.code, invalid.index);
  const chosenOptionId = input.chosenOptionId as number;
  const chosen = hechos.options.find((option) => option.optionId === chosenOptionId)!;

  const dilemmas = createDilemmaRepository(db, clock);
  const decisions = createDecisionRepository(db, clock);
  const assumptions = createAssumptionRepository(db, clock);
  const reviews = createBlindReviewRepository(db, clock);
  return withTransaction(db, async () => {
    // El estado y la confirmación se comprueban en el propio UPDATE antes de crear nada (D2).
    const marked = await dilemmas.markCommitted(dilemmaId, factsConfirmedAt);
    if (!marked) throw new DecisionNotCommittableError(dilemmaId, 'not_evaluated');
    const decision = await decisions.create({
      dilemmaId,
      chosenOptionId,
      reversibilityClass: 'canica',
      successCriterion: input.successCriterion.trim(),
      initialConfidence: input.initialConfidence as number,
      lMax: chosen.lMax.text.trim(),
      preMortem: null,
      containmentPlan: null,
      barbellSafe: null,
      barbellBet: null,
      sealedFacts: hechos,
      sealedEvaluation: evaluation,
      engineVersion: evaluation.engineVersion,
    });
    for (const [position, assumption] of input.assumptions.entries()) {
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
