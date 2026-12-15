/**
 * Revelado de la Revisión a Ciegas (`blind-review-reveal`, sin React). Una Revisión **Registrada**
 * (Decisión `reviewed`/`reverted`) se revela una sola vez (`revealed_at` = Reloj, D1), sin cambiar
 * `decision.status`; revelar de nuevo es un éxito sin escritura. Solo tras revelar se devuelve el
 * DTO cerrado de la comparación (`BlindReviewRevealView`, D3/D4): nunca Supuestos, L_max, Barbell,
 * Hechos sellados, motivos, `engineVersion`, la Evaluación sellada cruda, la justificación de
 * mantener ni fechas absolutas. Nunca registra contenido del usuario: errores con código e id.
 */
import {
  createBlindReviewRepository,
  createDecisionRepository,
  withTransaction,
  type Fulfillment,
  type ReversibilityClass,
  type SqlDatabase,
} from '@/db';
import type { Clock } from '@/lib/clock';

import { FULFILLMENT_VALUES, headerOf, READ_ONLY_CLOCK, RECORDED_STATUSES } from './blindReview';
import { BlindReviewError } from './errors';
import { dayNumber } from './schedule';
import { summarizeSealedEvaluation, type SealedEvaluationSummary } from './sealedEvaluation';

/** Vista cerrada de la comparación (D4). Solo existe con `revealed_at` no nulo. */
export interface BlindReviewRevealView {
  decisionId: number;
  dilemmaText: string;
  chosenOption: { description: string; isStatusQuo: boolean };
  reversibilityClass: ReversibilityClass;
  isReverted: boolean;
  /** Día del registro desde el compromiso (entero, `floor`). */
  recordedDayNumber: number;
  /** Lo que pensabas (día 0): Razonamiento Sellado permitido. */
  original: {
    successCriterion: string;
    /** Cifra escrita por el usuario (0–100); la UI la muestra como "N de 100", nunca con `%`. */
    initialConfidence: number;
    preMortem: string | null;
    containmentPlan: string | null;
    /** `null` si la Evaluación sellada no se reconoce (D5). */
    evaluation: SealedEvaluationSummary | null;
  };
  /** Lo que ocurrió (día N). */
  outcome: {
    actualOutcome: string;
    fulfillment: Fulfillment;
    unforeseenShocks: string[];
  };
}

export type RevealedReviewLoadResult =
  | { status: 'not_found' }
  | { status: 'not_eligible' }
  | { status: 'not_recorded' }
  | { status: 'not_revealed' }
  | { status: 'ready'; view: BlindReviewRevealView };

const isRecordedStatus = (status: string): boolean => (RECORDED_STATUSES as readonly string[]).includes(status);

/**
 * Revela la Revisión (D1): id válido (`not_found`) y, en **una** transacción, Decisión existente
 * (`not_found`) y `markRevealed` guardado. Si no escribe, relee: sin Revisión → `not_eligible`; sin
 * registrar → `not_recorded`; ya revelada → éxito sin escribir (idempotente); otro caso →
 * `state_conflict`. No cambia `decision.status`. Sin gate de crisis: no hay texto nuevo.
 * Devuelve `{ revealed: true }` solo si esta llamada escribió `revealed_at` (D8 de
 * `beta-anonymous-events`: el evento `revision_revelada` se emite una vez); ya revelada → `false`.
 */
export async function revealBlindReview(
  db: SqlDatabase,
  clock: Clock,
  decisionId: number,
): Promise<{ revealed: boolean }> {
  if (!Number.isSafeInteger(decisionId)) throw new BlindReviewError('not_found', decisionId);
  const decisions = createDecisionRepository(db, clock);
  const reviews = createBlindReviewRepository(db, clock);
  const now = clock.now().getTime();
  return withTransaction(db, async () => {
    const decision = await decisions.getById(decisionId);
    if (!decision) throw new BlindReviewError('not_found', decisionId);
    if (await reviews.markRevealed(decisionId, now)) return { revealed: true };
    const review = await reviews.getByDecision(decisionId);
    if (!review) throw new BlindReviewError('not_eligible', decisionId);
    if (review.recordedAt === null) throw new BlindReviewError('not_recorded', decisionId);
    if (review.revealedAt !== null) return { revealed: false };
    throw new BlindReviewError('state_conflict', decisionId);
  });
}

/**
 * Carga la comparación (D3): `not_found`, `not_eligible` (sin Revisión o Decisión fuera de
 * `reviewed`/`reverted`), `not_recorded`, `not_revealed` o `ready` con la vista. **Solo** `ready`
 * lleva contenido y solo si `revealed_at` (y por tanto `recorded_at`) no es nulo.
 */
export async function loadRevealedReview(db: SqlDatabase, decisionId: number): Promise<RevealedReviewLoadResult> {
  if (!Number.isSafeInteger(decisionId)) return { status: 'not_found' };
  const decision = await createDecisionRepository(db, READ_ONLY_CLOCK).getById(decisionId);
  if (!decision) return { status: 'not_found' };
  const review = await createBlindReviewRepository(db, READ_ONLY_CLOCK).getByDecision(decisionId);
  if (!review) return { status: 'not_eligible' };
  if (review.recordedAt === null) return { status: 'not_recorded' };
  if (review.revealedAt === null) return { status: 'not_revealed' };
  if (!isRecordedStatus(decision.status)) return { status: 'not_eligible' };
  const fulfillment = review.fulfillment;
  if (fulfillment === null || !(FULFILLMENT_VALUES as readonly string[]).includes(fulfillment)) {
    return { status: 'not_eligible' };
  }
  const shocks = Array.isArray(review.unforeseenShocks)
    ? (review.unforeseenShocks as unknown[]).filter((shock): shock is string => typeof shock === 'string')
    : [];
  return {
    status: 'ready',
    view: {
      ...(await headerOf(db, decision)),
      recordedDayNumber: dayNumber(decision.committedAt, review.recordedAt),
      original: {
        successCriterion: decision.successCriterion,
        initialConfidence: decision.initialConfidence,
        preMortem: decision.preMortem,
        containmentPlan: decision.containmentPlan,
        evaluation: summarizeSealedEvaluation(decision.sealedEvaluation, decision.chosenOptionId),
      },
      outcome: {
        actualOutcome: review.actualOutcome ?? '',
        fulfillment,
        unforeseenShocks: shocks,
      },
    },
  };
}
