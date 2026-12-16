/**
 * Assumption Check-in (`assumption-checkin`, no React). The user marks each Assumption of an
 * in-progress Decision as Intact, Weakened or Broken; Validity is always derived with
 * `deriveValidity` (never stored). `loadCheckin` returns a closed DTO (D3, anti-hindsight shield)
 * and `saveCheckin` writes in **one** transaction the new state of each changed Assumption and its
 * history row (`source = 'checkin'`), plus the Check-in log row (`checkin`, `checkin-reminders`
 * D1); `recordUnchangedCheckin` records a "Nothing has changed" Check-in. No free text (D6): the
 * crisis gate does not apply. Never logs user content.
 */
import {
  createAssumptionRepository,
  createBlindReviewRepository,
  createCheckinRepository,
  createDecisionRepository,
  createDilemmaRepository,
  createOptionRepository,
  withTransaction,
  type AssumptionState,
  type AssumptionWeight,
  type DecisionRecord,
  type ReversibilityClass,
  type SqlDatabase,
} from '@/db';
import type { Clock } from '@/lib/clock';

import { ACTIVE_DECISION_STATUSES } from './activeDecisions';
import { CheckinError } from './errors';

/** States of an Assumption, in selector order. */
export const ASSUMPTION_STATES = ['intact', 'weakened', 'broken'] as const satisfies readonly AssumptionState[];

/**
 * Allowed transitions (D1, `docs/domain-model.md`: `Intact ⇄ Weakened → Broken`):
 * intact → weakened, weakened → intact, intact → broken, weakened → broken. Broken is terminal.
 * Same state = no change (`false`: not a transition). Pure.
 */
export function isAllowedTransition(from: AssumptionState, to: AssumptionState): boolean {
  if (from === to || from === 'broken') return false;
  return ASSUMPTION_STATES.includes(to);
}

/** Assumption in the Check-in: only what is needed to mark its state (D3). */
export interface CheckinAssumption {
  id: number;
  position: number;
  text: string;
  weight: AssumptionWeight;
  state: AssumptionState;
}

/**
 * Closed Check-in view (D3): the Active data (without Validity or Barbell) plus text, weight and
 * state of the Assumptions. Never Criterion, Confidence, L_max, Pre-mortem, Containment, Barbell,
 * sealed Facts or Evaluation, or dates.
 */
export interface CheckinView {
  decisionId: number;
  dilemmaText: string;
  chosenOption: { description: string; isStatusQuo: boolean };
  reversibilityClass: ReversibilityClass;
  assumptions: CheckinAssumption[];
}

export type CheckinLoadResult =
  | { status: 'ready'; view: CheckinView }
  | { status: 'unavailable' }
  | { status: 'not_found' };

/** Change requested by the UI: only id and new state (never Validity). */
export interface CheckinChange {
  assumptionId: number;
  state: AssumptionState;
}

// Reads do not use the clock; the repositories require it in their constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

const isInProgressStatus = (decision: DecisionRecord): boolean =>
  (ACTIVE_DECISION_STATUSES as readonly string[]).includes(decision.status);

/** D2: in progress and without a recorded Actual Outcome. */
async function admitsCheckin(db: SqlDatabase, decision: DecisionRecord): Promise<boolean> {
  if (!isInProgressStatus(decision)) return false;
  const review = await createBlindReviewRepository(db, READ_ONLY_CLOCK).getByDecision(decision.id);
  return !review || review.recordedAt === null;
}

/** Loads the Check-in of a Decision: `not_found`, `unavailable` (D2, no data), or the closed view. */
export async function loadCheckin(db: SqlDatabase, decisionId: number): Promise<CheckinLoadResult> {
  const decision = await createDecisionRepository(db, READ_ONLY_CLOCK).getById(decisionId);
  if (!decision) return { status: 'not_found' };
  if (!(await admitsCheckin(db, decision))) return { status: 'unavailable' };

  const option = await createOptionRepository(db, READ_ONLY_CLOCK).getById(decision.chosenOptionId);
  const dilemma = await createDilemmaRepository(db, READ_ONLY_CLOCK).getById(decision.dilemmaId);
  const records = await createAssumptionRepository(db, READ_ONLY_CLOCK).listByDecision(decision.id);
  return {
    status: 'ready',
    view: {
      decisionId: decision.id,
      dilemmaText: dilemma?.text ?? '',
      chosenOption: { description: option?.description ?? '', isStatusQuo: option?.isStatusQuo ?? false },
      reversibilityClass: decision.reversibilityClass,
      assumptions: records.map(({ id, position, text, weight, state }) => ({ id, position, text, weight, state })),
    },
  };
}

const isState = (value: unknown): value is AssumptionState =>
  typeof value === 'string' && (ASSUMPTION_STATES as readonly string[]).includes(value);

/**
 * Saves a Check-in (D4). Validates outside the transaction (non-empty list, unique ids, known
 * states) and, in **one** transaction: existing Decision (`not_found`) in progress without an Actual
 * Outcome (`not_in_progress`), Assumptions of that Decision (`invalid_input`), discards same-state
 * changes (`empty` if none remain), allowed transitions (`invalid_transition`) and, for each change,
 * a guarded `changeState` (`state_conflict` if it does not write: ROLLBACK of everything), and the
 * `checkin` log row with the number of changes (`state_conflict` if it does not write). Everything
 * carries the same `changedAt` (`clock`). Returns how many Assumptions changed.
 */
export async function saveCheckin(
  db: SqlDatabase,
  clock: Clock,
  decisionId: number,
  changes: readonly CheckinChange[],
): Promise<{ changed: number }> {
  if (!Array.isArray(changes) || changes.length === 0) throw new CheckinError('empty', decisionId);
  const ids = new Set<number>();
  for (const change of changes) {
    if (!Number.isSafeInteger(change?.assumptionId) || !isState(change?.state) || ids.has(change.assumptionId)) {
      throw new CheckinError('invalid_input', decisionId);
    }
    ids.add(change.assumptionId);
  }

  const decisions = createDecisionRepository(db, clock);
  const assumptions = createAssumptionRepository(db, clock);
  const checkins = createCheckinRepository(db, clock);
  return withTransaction(db, async () => {
    const decision = await decisions.getById(decisionId);
    if (!decision) throw new CheckinError('not_found', decisionId);
    if (!(await admitsCheckin(db, decision))) throw new CheckinError('not_in_progress', decisionId);

    const current = new Map((await assumptions.listByDecision(decisionId)).map((a) => [a.id, a.state]));
    const pending: { assumptionId: number; from: AssumptionState; to: AssumptionState }[] = [];
    for (const change of changes) {
      const from = current.get(change.assumptionId);
      if (from === undefined) throw new CheckinError('invalid_input', decisionId);
      if (from === change.state) continue;
      if (!isAllowedTransition(from, change.state)) throw new CheckinError('invalid_transition', decisionId);
      pending.push({ assumptionId: change.assumptionId, from, to: change.state });
    }
    if (pending.length === 0) throw new CheckinError('empty', decisionId);

    const changedAt = clock.now().getTime();
    for (const { assumptionId, from, to } of pending) {
      const written = await assumptions.changeState({ assumptionId, decisionId, from, to, source: 'checkin', changedAt });
      if (!written) throw new CheckinError('state_conflict', decisionId);
    }
    const recorded = await checkins.insert({ decisionId, completedAt: changedAt, changedCount: pending.length });
    if (!recorded) throw new CheckinError('state_conflict', decisionId);
    return { changed: pending.length };
  });
}

/**
 * Records a Check-in without changes ("Nothing has changed", `checkin-reminders` D8): in one
 * transaction, existing Decision (`not_found`) in progress without an Actual Outcome
 * (`not_in_progress`), and inserts the `checkin` row with `changedCount = 0` (`state_conflict` if
 * the `INSERT` guard does not write). Touches no Assumption. Returns the recorded instant.
 */
export async function recordUnchangedCheckin(
  db: SqlDatabase,
  clock: Clock,
  decisionId: number,
): Promise<{ completedAt: number }> {
  if (!Number.isSafeInteger(decisionId)) throw new CheckinError('not_found', decisionId);
  const decisions = createDecisionRepository(db, clock);
  const checkins = createCheckinRepository(db, clock);
  return withTransaction(db, async () => {
    const decision = await decisions.getById(decisionId);
    if (!decision) throw new CheckinError('not_found', decisionId);
    if (!(await admitsCheckin(db, decision))) throw new CheckinError('not_in_progress', decisionId);
    const completedAt = clock.now().getTime();
    const recorded = await checkins.insert({ decisionId, completedAt, changedCount: 0 });
    if (!recorded) throw new CheckinError('state_conflict', decisionId);
    return { completedAt };
  });
}
