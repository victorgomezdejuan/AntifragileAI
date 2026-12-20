/**
 * Blind Review reveal (`blind-review-reveal`, no React). A **Recorded** Review (`reviewed`/`reverted`
 * Decision) is revealed only once (`revealed_at` = Clock, D1), without changing `decision.status`;
 * revealing again is a success with no write. Only after revealing is the closed comparison DTO
 * returned (`BlindReviewRevealView`, D3/D4): never Assumptions, Barbell, sealed Facts (only the
 * sealed L_max text and size, `review-exposure-outcome` D6), reasons, `engineVersion`, the raw sealed Evaluation, the keep justification, or absolute dates.
 * Never logs user content: errors carry a code and an id.
 */
import {
  createBlindReviewRepository,
  createDecisionRepository,
  withTransaction,
  type ActualLoss,
  type DecisionStatus,
  type Fulfillment,
  type ReversibilityClass,
  type SqlDatabase,
} from '@/db';
import type { Clock } from '@/lib/clock';

import { FULFILLMENT_VALUES, headerOf, READ_ONLY_CLOCK, RECORDED_STATUSES } from './blindReview';
import { BlindReviewError } from './errors';
import {
  compareLossWithLMax,
  isActualLoss,
  sealedLMaxMagnitude,
  type DownsideCheck,
  type SealedLMaxMagnitude,
} from './exposure';
import { dayNumber } from './schedule';
import { summarizeSealedEvaluation, type SealedEvaluationSummary } from './sealedEvaluation';

/** Closed comparison view (D4). Only exists with a non-null `revealed_at`. */
export interface BlindReviewRevealView {
  decisionId: number;
  dilemmaText: string;
  chosenOption: { description: string; isStatusQuo: boolean };
  reversibilityClass: ReversibilityClass;
  isReverted: boolean;
  /** Day of recording since commitment (integer, `floor`). */
  recordedDayNumber: number;
  /** What you thought (day 0): allowed Sealed Reasoning. */
  original: {
    successCriterion: string;
    /** Number written by the user (0–100); the UI shows it as "N of 100", never with `%`. */
    initialConfidence: number;
    preMortem: string | null;
    containmentPlan: string | null;
    /** Sealed Experiment of a Canica (`canica-experiment-framing`, D9), or `null` if there is none. */
    experiment: { learning: string; costCap: string; stopRule: string } | null;
    /**
     * Sealed L_max (`review-exposure-outcome`, D6): the Decision's text trimmed (`''` → `null`) and
     * the size from the chosen Option's sealed Facts (`null` if not declared or unreadable).
     */
    lMax: { text: string | null; magnitude: SealedLMaxMagnitude | null };
    /** `null` if the sealed Evaluation is not recognized (D5). */
    evaluation: SealedEvaluationSummary | null;
  };
  /** What happened (day N). */
  outcome: {
    actualOutcome: string;
    fulfillment: Fulfillment;
    unforeseenShocks: string[];
    /**
     * Actual Loss, unexpected benefit and the derived Downside Check (`review-exposure-outcome`,
     * D6, never persisted); `null` for Reviews recorded before v11.
     */
    exposure: { actualLoss: ActualLoss; unexpectedGain: boolean; downside: DownsideCheck } | null;
  };
}

export type RevealedReviewLoadResult =
  | { status: 'not_found' }
  | { status: 'not_eligible' }
  | { status: 'not_recorded' }
  | { status: 'not_revealed' }
  | { status: 'ready'; view: BlindReviewRevealView };

/**
 * Statuses whose revealed comparison can be read (D5 of `decision-history`): the recorded ones plus
 * `archived` (archiving happens only after revealing). `markRevealed` and the Review tab still
 * exclude `archived`.
 */
export const REVEAL_VIEW_STATUSES = [...RECORDED_STATUSES, 'archived'] as const satisfies readonly DecisionStatus[];

const isRevealViewStatus = (status: string): boolean => (REVEAL_VIEW_STATUSES as readonly string[]).includes(status);

/**
 * Reveals the Review (D1): valid id (`not_found`) and, in **one** transaction, existing Decision
 * (`not_found`) and guarded `markRevealed`. If it does not write, re-reads: no Review → `not_eligible`;
 * not recorded → `not_recorded`; already revealed → success without writing (idempotent); otherwise →
 * `state_conflict`. Does not change `decision.status`. No crisis gate: there is no new text.
 * Returns `{ revealed: true }` only if this call wrote `revealed_at` (D8 of
 * `beta-anonymous-events`: the `revision_revelada` event is emitted once); already revealed → `false`.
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
 * Loads the comparison (D3): `not_found`, `not_eligible` (no Review, or Decision outside
 * `REVEAL_VIEW_STATUSES`: `reviewed`/`reverted`/`archived`), `not_recorded`, `not_revealed`, or `ready` with the view. **Only** `ready`
 * carries content, and only if `revealed_at` (and therefore `recorded_at`) is not null.
 */
export async function loadRevealedReview(db: SqlDatabase, decisionId: number): Promise<RevealedReviewLoadResult> {
  if (!Number.isSafeInteger(decisionId)) return { status: 'not_found' };
  const decision = await createDecisionRepository(db, READ_ONLY_CLOCK).getById(decisionId);
  if (!decision) return { status: 'not_found' };
  const review = await createBlindReviewRepository(db, READ_ONLY_CLOCK).getByDecision(decisionId);
  if (!review) return { status: 'not_eligible' };
  if (review.recordedAt === null) return { status: 'not_recorded' };
  if (review.revealedAt === null) return { status: 'not_revealed' };
  if (!isRevealViewStatus(decision.status)) return { status: 'not_eligible' };
  const fulfillment = review.fulfillment;
  if (fulfillment === null || !(FULFILLMENT_VALUES as readonly string[]).includes(fulfillment)) {
    return { status: 'not_eligible' };
  }
  const lMaxMagnitude = sealedLMaxMagnitude(decision.sealedFacts, decision.chosenOptionId);
  const lMaxText = typeof decision.lMax === 'string' ? decision.lMax.trim() : '';
  const exposure =
    isActualLoss(review.actualLoss) && typeof review.unexpectedGain === 'boolean'
      ? {
          actualLoss: review.actualLoss,
          unexpectedGain: review.unexpectedGain,
          // Derived on every read, never stored (`CONSTRAINTS.md`).
          downside: compareLossWithLMax(review.actualLoss, lMaxMagnitude),
        }
      : null;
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
        experiment: decision.experiment
          ? {
              learning: decision.experiment.learning,
              costCap: decision.experiment.costCap,
              stopRule: decision.experiment.stopRule,
            }
          : null,
        lMax: { text: lMaxText.length > 0 ? lMaxText : null, magnitude: lMaxMagnitude },
        evaluation: summarizeSealedEvaluation(decision.sealedEvaluation, decision.chosenOptionId),
      },
      outcome: {
        actualOutcome: review.actualOutcome ?? '',
        fulfillment,
        unforeseenShocks: shocks,
        exposure,
      },
    },
  };
}
