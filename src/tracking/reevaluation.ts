/**
 * Reevaluation of a Stale Decision (`stale-reevaluation`, no React). When an in-progress Decision
 * without an Actual Outcome has some Broken Key Assumption (derived Validity Stale), the user
 * answers the Reevaluation Alert: **maintain** (mandatory justification, goes through the crisis
 * gate), **revert** (Decision → `reverted`) or **reopen** (`draft` Dilemma linked through
 * `replaces_decision_id`). Each answer is written in **one** transaction with the eligibility guard
 * (D2) in the `WHERE` of the `INSERT` itself into the append-only `reevaluation` log.
 * Never logs user content: errors carry a code and an id.
 */
import {
  createAssumptionRepository,
  createBlindReviewRepository,
  createDecisionRepository,
  createDilemmaRepository,
  createOptionRepository,
  createReevaluationRepository,
  withTransaction,
  type DecisionRecord,
  type DilemmaStatus,
  type ReversibilityClass,
  type SqlDatabase,
} from '@/db';
import type { Clock } from '@/lib/clock';
import { CrisisSignalError, hasCrisisSignal } from '@/safety';

import { ACTIVE_DECISION_STATUSES } from './activeDecisions';
import { ReevaluationError } from './errors';

/** Limits of the keep justification (D5), length after `trim`. */
export const REEVALUATION_LIMITS = {
  justificationMax: 500,
} as const;

/** Last recorded non-terminal answer (reverting takes the Decision out of Reevaluation). */
export type ReevaluationLastAction = 'maintain' | 'reopen';

/**
 * Closed Reevaluation view (D8, anti-hindsight shield): the Check-in header data, the text of the
 * Broken Key Assumptions (the cause of the Alert), the last answer, and the linked non-discarded
 * Dilemma. Never Criterion, Confidence, L_max, Pre-mortem, Containment, Barbell, sealed Facts or
 * Evaluation, non-broken Assumptions, the stored justification, or dates.
 */
export interface ReevaluationView {
  decisionId: number;
  dilemmaText: string;
  chosenOption: { description: string; isStatusQuo: boolean };
  reversibilityClass: ReversibilityClass;
  brokenKeyAssumptions: { id: number; text: string }[];
  lastAction: ReevaluationLastAction | null;
  linkedDilemma: { id: number; status: DilemmaStatus } | null;
}

export type ReevaluationLoadResult =
  | { status: 'ready'; view: ReevaluationView }
  | { status: 'unavailable' }
  | { status: 'not_found' };

// Reads do not use the clock; the repositories require it in their constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

const isInProgressStatus = (decision: DecisionRecord): boolean =>
  (ACTIVE_DECISION_STATUSES as readonly string[]).includes(decision.status);

/**
 * D2: in progress (`active`/`pending_review`), without an Actual Outcome and with some Broken Key
 * Assumption (equivalent to `deriveValidity === 'stale'`; Validity is never stored).
 */
export async function admitsReevaluation(db: SqlDatabase, decision: DecisionRecord): Promise<boolean> {
  if (!isInProgressStatus(decision)) return false;
  const review = await createBlindReviewRepository(db, READ_ONLY_CLOCK).getByDecision(decision.id);
  if (review && review.recordedAt !== null) return false;
  const assumptions = await createAssumptionRepository(db, READ_ONLY_CLOCK).listByDecision(decision.id);
  return assumptions.some((a) => a.weight === 'key' && a.state === 'broken');
}

/** Loads the Reevaluation: `not_found`, `unavailable` (D2, no data), or the closed view. */
export async function loadReevaluation(db: SqlDatabase, decisionId: number): Promise<ReevaluationLoadResult> {
  const decision = await createDecisionRepository(db, READ_ONLY_CLOCK).getById(decisionId);
  if (!decision) return { status: 'not_found' };
  if (!(await admitsReevaluation(db, decision))) return { status: 'unavailable' };

  const option = await createOptionRepository(db, READ_ONLY_CLOCK).getById(decision.chosenOptionId);
  const dilemmas = createDilemmaRepository(db, READ_ONLY_CLOCK);
  const dilemma = await dilemmas.getById(decision.dilemmaId);
  const assumptions = await createAssumptionRepository(db, READ_ONLY_CLOCK).listByDecision(decision.id);
  const linked = await dilemmas.getActiveReplacement(decision.id);
  return {
    status: 'ready',
    view: {
      decisionId: decision.id,
      dilemmaText: dilemma?.text ?? '',
      chosenOption: { description: option?.description ?? '', isStatusQuo: option?.isStatusQuo ?? false },
      reversibilityClass: decision.reversibilityClass,
      brokenKeyAssumptions: assumptions
        .filter((a) => a.weight === 'key' && a.state === 'broken')
        .map(({ id, text }) => ({ id, text })),
      lastAction: await createReevaluationRepository(db, READ_ONLY_CLOCK).lastAction(decision.id),
      linkedDilemma: linked ? { id: linked.id, status: linked.status } : null,
    },
  };
}

/** D5: the justification goes through the local crisis gate (offline, boolean only). */
export function justificationHasCrisisSignal(justification: string): boolean {
  return hasCrisisSignal([justification]);
}

/** D5: 1–500 characters after `trim`. */
export function isValidJustification(justification: string): boolean {
  const length = justification.trim().length;
  if (length === 0) return false;
  return length <= REEVALUATION_LIMITS.justificationMax;
}

const assertId = (decisionId: number): void => {
  if (!Number.isSafeInteger(decisionId)) throw new ReevaluationError('not_found', decisionId);
};

/**
 * Maintains the Decision (D5/D6): crisis gate **before** validating and opening the transaction
 * (`CrisisSignalError('local')`, nothing is written), validation (`invalid_justification`) and, in
 * one transaction, existing Decision (`not_found`) and a `maintain` row with the trimmed
 * justification (`not_eligible` if the `INSERT` guard does not write). The Decision stays in
 * progress and Stale.
 */
export async function maintainDecision(
  db: SqlDatabase,
  clock: Clock,
  decisionId: number,
  justification: string,
): Promise<void> {
  assertId(decisionId);
  if (typeof justification !== 'string') throw new ReevaluationError('invalid_justification', decisionId);
  if (justificationHasCrisisSignal(justification)) throw new CrisisSignalError('local');
  if (!isValidJustification(justification)) throw new ReevaluationError('invalid_justification', decisionId);

  const decisions = createDecisionRepository(db, clock);
  const reevaluations = createReevaluationRepository(db, clock);
  await withTransaction(db, async () => {
    if (!(await decisions.getById(decisionId))) throw new ReevaluationError('not_found', decisionId);
    const written = await reevaluations.insert({
      decisionId,
      action: 'maintain',
      justification: justification.trim(),
      dilemmaId: null,
      createdAt: clock.now().getTime(),
    });
    if (!written) throw new ReevaluationError('not_eligible', decisionId);
  });
}

/**
 * Reverts the Decision (D6/D7): in one transaction, existing Decision (`not_found`), guarded
 * `revert` row (`not_eligible`) and guarded `markReverted` (`state_conflict` if it does not write:
 * ROLLBACK). Does not touch the Blind Review or the original Dilemma. The caller then syncs the
 * Check-in reminders (`syncCheckinReminders` cancels `checkin-<id>`).
 */
export async function revertDecision(db: SqlDatabase, clock: Clock, decisionId: number): Promise<void> {
  assertId(decisionId);
  const decisions = createDecisionRepository(db, clock);
  const reevaluations = createReevaluationRepository(db, clock);
  await withTransaction(db, async () => {
    if (!(await decisions.getById(decisionId))) throw new ReevaluationError('not_found', decisionId);
    const written = await reevaluations.insert({
      decisionId,
      action: 'revert',
      justification: null,
      dilemmaId: null,
      createdAt: clock.now().getTime(),
    });
    if (!written) throw new ReevaluationError('not_eligible', decisionId);
    if (!(await decisions.markReverted(decisionId))) throw new ReevaluationError('state_conflict', decisionId);
  });
}

/**
 * Reopens the Decision as a new Dilemma (D4/D6): in one transaction, existing (`not_found`) and
 * eligible (`not_eligible`) Decision, with no linked non-discarded Dilemma (`already_reopened`);
 * creates a `draft` Dilemma with `replaces_decision_id`, the original's text, archetype and
 * language, and copies its Options (description, position, status quo and `hidden`), without
 * Facts; and inserts the `reopen` row with its `dilemma_id` (guard in the `WHERE`; `not_eligible`
 * and ROLLBACK of the Dilemma if it does not write). The original Decision stays in progress until
 * its Review.
 */
export async function reopenDecision(
  db: SqlDatabase,
  clock: Clock,
  decisionId: number,
): Promise<{ dilemmaId: number }> {
  assertId(decisionId);
  const decisions = createDecisionRepository(db, clock);
  const dilemmas = createDilemmaRepository(db, clock);
  const options = createOptionRepository(db, clock);
  const reevaluations = createReevaluationRepository(db, clock);
  return withTransaction(db, async () => {
    const decision = await decisions.getById(decisionId);
    if (!decision) throw new ReevaluationError('not_found', decisionId);
    if (!(await admitsReevaluation(db, decision))) throw new ReevaluationError('not_eligible', decisionId);
    if (await dilemmas.getActiveReplacement(decisionId)) throw new ReevaluationError('already_reopened', decisionId);

    const original = await dilemmas.getById(decision.dilemmaId);
    if (!original) throw new ReevaluationError('not_found', decisionId);
    const created = await dilemmas.create({
      text: original.text,
      archetype: original.archetype,
      language: original.language,
      status: 'draft',
      replacesDecisionId: decisionId,
    });
    for (const option of await options.listByDilemma(original.id)) {
      await options.create({
        dilemmaId: created.id,
        position: option.position,
        description: option.description,
        isStatusQuo: option.isStatusQuo,
        hidden: option.hidden,
      });
    }
    const written = await reevaluations.insert({
      decisionId,
      action: 'reopen',
      justification: null,
      dilemmaId: created.id,
      createdAt: clock.now().getTime(),
    });
    if (!written) throw new ReevaluationError('not_eligible', decisionId);
    return { dilemmaId: created.id };
  });
}
