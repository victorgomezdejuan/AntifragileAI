/**
 * Blind Review: recording of the Actual Outcome (`blind-review-record`, no React). Availability is
 * derived from `scheduled_for` and the Clock (D3); the record is unique and irreversible and is
 * written in **one** transaction with the guards in the `WHERE` (D6). The DTOs are closed (D8,
 * anti-hindsight shield): never Initial Confidence, Assumptions, L_max, Pre-mortem, Containment,
 * Barbell, or sealed Facts or Evaluation. Only exception: the Success Criterion in
 * `BlindReviewView` (D1). Never logs user content: errors carry a code and an id.
 */
import {
  createBlindReviewRepository,
  createDecisionRepository,
  createDilemmaRepository,
  createOptionRepository,
  createReevaluationRepository,
  withTransaction,
  type ActualLoss,
  type DecisionRecord,
  type DecisionStatus,
  type Fulfillment,
  type ReversibilityClass,
  type SqlDatabase,
} from '@/db';
import type { Clock } from '@/lib/clock';
import { CrisisSignalError, hasCrisisSignal } from '@/safety';

import { BlindReviewError, type BlindReviewErrorCode } from './errors';
import { isActualLoss } from './exposure';
import { dayNumber, daysUntilAvailable, isReviewAvailable } from './schedule';

/** Recording limits (D6), lengths after `trim`. */
export const BLIND_REVIEW_LIMITS = {
  outcomeMax: 1000,
  shockMax: 160,
  shocksMax: 3,
} as const;

/** Fulfillment of the Success Criterion, in UI order (no numeric values). */
export const FULFILLMENT_VALUES = ['met', 'partial', 'not_met'] as const satisfies readonly Fulfillment[];

/** Statuses whose unrecorded Review can be recorded (D3): reverted ones too. */
export const REVIEWABLE_STATUSES = ['active', 'pending_review', 'reverted'] as const satisfies readonly DecisionStatus[];

/** Statuses of a recorded Review (pending reveal or revealed) listed by the tab (D9). */
export const RECORDED_STATUSES = ['reviewed', 'reverted'] as const satisfies readonly DecisionStatus[];

/** `revealed` (`blind-review-reveal`, D8): Review recorded and already revealed. */
export type BlindReviewAvailability = 'available' | 'scheduled' | 'recorded' | 'revealed';

/**
 * Closed summary for the Review list (D8). Only `scheduled` carries days (integers). Never
 * Criterion, Confidence, Assumptions, L_max, Pre-mortem, Containment, Barbell (nor `hasBarbell`, D2),
 * sealed Facts/Evaluation, `engineVersion`, or the keep justification.
 */
export interface BlindReviewSummary {
  decisionId: number;
  dilemmaText: string;
  chosenOption: { description: string; isStatusQuo: boolean };
  reversibilityClass: ReversibilityClass;
  isReverted: boolean;
  availability: BlindReviewAvailability;
  daysUntilAvailable: number | null;
}

/**
 * Closed view of the recording form (D8). `successCriterion` is the **only** exception to the
 * shield (D1 of `blind-review-record`, `CONSTRAINTS.md`): Fulfillment is judged against it.
 * To remove it, just drop this field, its read in `loadBlindReview`, and its render.
 */
export interface BlindReviewView {
  decisionId: number;
  dilemmaText: string;
  chosenOption: { description: string; isStatusQuo: boolean };
  reversibilityClass: ReversibilityClass;
  isReverted: boolean;
  /** Day since commitment (integer, `floor`). */
  dayNumber: number;
  /** D1: sealed Success Criterion (user content). */
  successCriterion: string;
}

export type BlindReviewLoadResult =
  | { status: 'not_found' }
  | { status: 'not_eligible' }
  | { status: 'recorded' }
  | { status: 'revealed' }
  | { status: 'scheduled'; daysUntilAvailable: number }
  | { status: 'ready'; view: BlindReviewView };

/**
 * What the form submits (not normalized). `fulfillment`, `actualLoss` and `unexpectedGain` have no
 * default value (`unexpectedGain`/`actualLoss`: `review-exposure-outcome`, D2).
 */
export interface BlindReviewInput {
  actualOutcome: string;
  fulfillment: Fulfillment | null;
  actualLoss: ActualLoss | null;
  unexpectedGain: boolean | null;
  shocks: readonly string[];
}

export type BlindReviewInputCode = Extract<
  BlindReviewErrorCode,
  | 'invalid_outcome'
  | 'invalid_fulfillment'
  | 'invalid_actual_loss'
  | 'invalid_unexpected_gain'
  | 'too_many_shocks'
  | 'shock_too_long'
>;

export type BlindReviewValidation =
  | {
      ok: true;
      value: {
        actualOutcome: string;
        fulfillment: Fulfillment;
        actualLoss: ActualLoss;
        unexpectedGain: boolean;
        shocks: string[];
      };
    }
  | { ok: false; code: BlindReviewInputCode };

// Reads do not use the clock; the repositories require it in their constructor.
export const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

const isReviewable = (status: DecisionStatus): boolean => (REVIEWABLE_STATUSES as readonly string[]).includes(status);

/**
 * D4 of `decision-history`: whether the Decision was reverted. Archiving overwrites
 * `status = 'reverted'`, so an `archived` Decision keeps the mark if its Reevaluation log has a
 * `revert` row (`revertDecision` always writes it in the same transaction). Never reads the
 * justification.
 */
export async function isRevertedDecision(db: SqlDatabase, decision: DecisionRecord): Promise<boolean> {
  if (decision.status === 'reverted') return true;
  if (decision.status !== 'archived') return false;
  return createReevaluationRepository(db, READ_ONLY_CLOCK).hasRevert(decision.id);
}

/** Closed header shared by the Review DTOs (also used by `reveal.ts`; not exported from `index`). */
export async function headerOf(db: SqlDatabase, decision: DecisionRecord) {
  const option = await createOptionRepository(db, READ_ONLY_CLOCK).getById(decision.chosenOptionId);
  const dilemma = await createDilemmaRepository(db, READ_ONLY_CLOCK).getById(decision.dilemmaId);
  return {
    decisionId: decision.id,
    dilemmaText: dilemma?.text ?? '',
    chosenOption: { description: option?.description ?? '', isStatusQuo: option?.isStatusQuo ?? false },
    reversibilityClass: decision.reversibilityClass,
    isReverted: await isRevertedDecision(db, decision),
  };
}

/**
 * Review tab list (D9): Available (`scheduled_for ASC`), Scheduled (`scheduled_for ASC`),
 * Recorded but not revealed (`recorded_at DESC`) and Revealed (`revealed_at DESC`,
 * `blind-review-reveal` D8), in that order. Includes `active`/`pending_review`/`reverted` without
 * an Actual Outcome and recorded `reviewed`/`reverted`; excludes `archived`.
 */
export async function listBlindReviews(db: SqlDatabase, clock: Clock): Promise<BlindReviewSummary[]> {
  const now = clock.now().getTime();
  const reviews = createBlindReviewRepository(db, READ_ONLY_CLOCK);
  const decisions = await createDecisionRepository(db, READ_ONLY_CLOCK).listByStatus([
    ...REVIEWABLE_STATUSES,
    'reviewed',
  ]);

  const available: { at: number; item: BlindReviewSummary }[] = [];
  const scheduled: { at: number; item: BlindReviewSummary }[] = [];
  const recorded: { at: number; item: BlindReviewSummary }[] = [];
  const revealed: { at: number; item: BlindReviewSummary }[] = [];
  for (const decision of decisions) {
    const review = await reviews.getByDecision(decision.id);
    if (!review) continue;
    if (review.recordedAt === null) {
      if (!isReviewable(decision.status)) continue;
      const header = await headerOf(db, decision);
      if (isReviewAvailable(review.scheduledFor, review.recordedAt, now)) {
        available.push({ at: review.scheduledFor, item: { ...header, availability: 'available', daysUntilAvailable: null } });
      } else {
        scheduled.push({
          at: review.scheduledFor,
          item: { ...header, availability: 'scheduled', daysUntilAvailable: daysUntilAvailable(review.scheduledFor, now) },
        });
      }
    } else if ((RECORDED_STATUSES as readonly string[]).includes(decision.status)) {
      const header = await headerOf(db, decision);
      if (review.revealedAt === null) {
        recorded.push({ at: review.recordedAt, item: { ...header, availability: 'recorded', daysUntilAvailable: null } });
      } else {
        revealed.push({ at: review.revealedAt, item: { ...header, availability: 'revealed', daysUntilAvailable: null } });
      }
    }
  }
  available.sort((a, b) => a.at - b.at || a.item.decisionId - b.item.decisionId);
  scheduled.sort((a, b) => a.at - b.at || a.item.decisionId - b.item.decisionId);
  recorded.sort((a, b) => b.at - a.at || b.item.decisionId - a.item.decisionId);
  revealed.sort((a, b) => b.at - a.at || b.item.decisionId - a.item.decisionId);
  return [...available, ...scheduled, ...recorded, ...revealed].map(({ item }) => item);
}

/**
 * Loads the form (D8): `not_found`, `recorded` (already recorded, not revealed), `revealed` (already
 * revealed: the screen loads the comparison with `loadRevealedReview`), `not_eligible` (status
 * without a recordable Review or without a Review), `scheduled` with the remaining days, or `ready`
 * with the view. Non-`ready` states carry no content.
 */
export async function loadBlindReview(db: SqlDatabase, clock: Clock, decisionId: number): Promise<BlindReviewLoadResult> {
  if (!Number.isSafeInteger(decisionId)) return { status: 'not_found' };
  const decision = await createDecisionRepository(db, READ_ONLY_CLOCK).getById(decisionId);
  if (!decision) return { status: 'not_found' };
  const review = await createBlindReviewRepository(db, READ_ONLY_CLOCK).getByDecision(decisionId);
  if (!review) return { status: 'not_eligible' };
  if (review.recordedAt !== null) return { status: review.revealedAt === null ? 'recorded' : 'revealed' };
  if (!isReviewable(decision.status)) return { status: 'not_eligible' };
  const now = clock.now().getTime();
  if (!isReviewAvailable(review.scheduledFor, review.recordedAt, now)) {
    return { status: 'scheduled', daysUntilAvailable: daysUntilAvailable(review.scheduledFor, now) };
  }
  return {
    status: 'ready',
    view: {
      ...(await headerOf(db, decision)),
      dayNumber: dayNumber(decision.committedAt, now),
      // D1 (explicit exception to the shield): remove here if rejected in the PR.
      successCriterion: decision.successCriterion,
    },
  };
}

/**
 * D4: moves `active` Decisions whose Review is due and unrecorded to `pending_review` (a single
 * guarded `UPDATE`). Never touches `reverted`. Never throws or logs content: returns the number of
 * changed rows, or `null` if it failed (in development, only a code).
 */
export async function promoteDueReviews(db: SqlDatabase, clock: Clock): Promise<number | null> {
  try {
    const now = clock.now().getTime();
    return await createDecisionRepository(db, clock).markPendingReviewDue(now);
  } catch {
    if (__DEV__) {
      console.warn('[review] promote_due_failed');
    }
    return null;
  }
}

/** Crisis gate (D6): Actual Outcome and shocks, local and offline; boolean only. */
export function blindReviewHasCrisisSignal(input: Pick<BlindReviewInput, 'actualOutcome' | 'shocks'>): boolean {
  return hasCrisisSignal([input.actualOutcome, ...input.shocks]);
}

/**
 * Pure validation (D6): Actual Outcome 1–1000 after `trim`; known Fulfillment (no default value);
 * known Actual Loss and a boolean unexpected benefit (`review-exposure-outcome`, D2, no default
 * values); shocks trimmed, empty ones discarded, at most 3 and each ≤ 160. Order: outcome →
 * fulfillment → loss → benefit → shocks.
 */
export function validateBlindReviewInput(input: BlindReviewInput): BlindReviewValidation {
  const actualOutcome = typeof input.actualOutcome === 'string' ? input.actualOutcome.trim() : '';
  if (actualOutcome.length === 0 || actualOutcome.length > BLIND_REVIEW_LIMITS.outcomeMax) {
    return { ok: false, code: 'invalid_outcome' };
  }
  if (!(FULFILLMENT_VALUES as readonly unknown[]).includes(input.fulfillment)) {
    return { ok: false, code: 'invalid_fulfillment' };
  }
  if (!isActualLoss(input.actualLoss)) return { ok: false, code: 'invalid_actual_loss' };
  if (typeof input.unexpectedGain !== 'boolean') return { ok: false, code: 'invalid_unexpected_gain' };
  const raw = Array.isArray(input.shocks) ? input.shocks : [];
  const shocks = raw.map((shock) => (typeof shock === 'string' ? shock.trim() : '')).filter((shock) => shock.length > 0);
  if (shocks.length > BLIND_REVIEW_LIMITS.shocksMax) return { ok: false, code: 'too_many_shocks' };
  if (shocks.some((shock) => shock.length > BLIND_REVIEW_LIMITS.shockMax)) return { ok: false, code: 'shock_too_long' };
  return {
    ok: true,
    value: {
      actualOutcome,
      fulfillment: input.fulfillment as Fulfillment,
      actualLoss: input.actualLoss,
      unexpectedGain: input.unexpectedGain,
      shocks,
    },
  };
}

/**
 * Records the Actual Outcome (D6): valid id (`not_found`), crisis gate **before** validating and
 * opening the transaction (`CrisisSignalError('local')`, nothing is written), validation by code
 * and, in **one** transaction: existing Decision (`not_found`), guarded `blindReviewRepository.record`
 * (if it does not write: `already_recorded` / `not_eligible` / `not_available` / `state_conflict`)
 * and, if it was in progress, `markReviewed` (`state_conflict` and ROLLBACK if it does not write). A
 * reverted Decision stays `reverted`. The caller then syncs the Check-in reminders.
 */
export async function recordBlindReview(
  db: SqlDatabase,
  clock: Clock,
  decisionId: number,
  input: BlindReviewInput,
): Promise<void> {
  if (!Number.isSafeInteger(decisionId)) throw new BlindReviewError('not_found', decisionId);
  const texts = [
    typeof input.actualOutcome === 'string' ? input.actualOutcome : '',
    ...(Array.isArray(input.shocks) ? input.shocks.filter((s): s is string => typeof s === 'string') : []),
  ];
  if (hasCrisisSignal(texts)) throw new CrisisSignalError('local');
  const validation = validateBlindReviewInput(input);
  if (!validation.ok) throw new BlindReviewError(validation.code, decisionId);
  const { actualOutcome, fulfillment, actualLoss, unexpectedGain, shocks } = validation.value;

  const decisions = createDecisionRepository(db, clock);
  const reviews = createBlindReviewRepository(db, clock);
  const now = clock.now().getTime();
  await withTransaction(db, async () => {
    const decision = await decisions.getById(decisionId);
    if (!decision) throw new BlindReviewError('not_found', decisionId);
    const written = await reviews.record(
      decisionId,
      { recordedAt: now, actualOutcome, fulfillment, unforeseenShocks: shocks, actualLoss, unexpectedGain },
      now,
    );
    if (!written) {
      const review = await reviews.getByDecision(decisionId);
      if (!review) throw new BlindReviewError('not_eligible', decisionId);
      if (review.recordedAt !== null) throw new BlindReviewError('already_recorded', decisionId);
      if (!isReviewable(decision.status)) throw new BlindReviewError('not_eligible', decisionId);
      if (now < review.scheduledFor) throw new BlindReviewError('not_available', decisionId);
      throw new BlindReviewError('state_conflict', decisionId);
    }
    if (decision.status === 'active' || decision.status === 'pending_review') {
      if (!(await decisions.markReviewed(decisionId))) throw new BlindReviewError('state_conflict', decisionId);
    }
  });
}
