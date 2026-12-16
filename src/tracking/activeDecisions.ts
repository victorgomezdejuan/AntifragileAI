import {
  createAssumptionRepository,
  createBlindReviewRepository,
  createDecisionRepository,
  createDilemmaRepository,
  createOptionRepository,
  createReevaluationRepository,
  type DecisionStatus,
  type ReversibilityClass,
  type SqlDatabase,
} from '@/db';
import type { Clock } from '@/lib/clock';

import { isCheckinDue } from './checkinSchedule';
import { isReminderEligible, loadCheckinAnchor } from './reminders';
import { deriveValidity, VALIDITY_VALUES, type Validity } from './validity';

/** "In progress" statuses listed by the Active tab (D1): Pending review does not disappear before being reviewed. */
export const ACTIVE_DECISION_STATUSES = ['active', 'pending_review'] as const satisfies readonly DecisionStatus[];

/**
 * State of the Reevaluation Alert on the Card (`stale-reevaluation`, D8): `none` if it is not Stale
 * and in progress without an Actual Outcome; if it is, the last recorded response (`maintained`/
 * `reopened`) or `pending` if there is none.
 */
export type ReevaluationBadge = 'none' | 'pending' | 'maintained' | 'reopened';

/**
 * Closed summary of a Decision for Active (D3, anti-hindsight shield): only the chosen Option, the
 * Dilemma text, the sealed class, the derived Validity, whether it has a Barbell (boolean), whether
 * the Check-in is due (boolean, `checkin-reminders` D9) and the Reevaluation Alert code
 * (`stale-reevaluation` D8, no justification). Never Criterion, Confidence, Assumptions, L_max,
 * Pre-mortem, Containment, Barbell parts, sealed Facts/Evaluation, or dates.
 */
export interface ActiveDecisionSummary {
  id: number;
  dilemmaText: string;
  chosenOption: { description: string; isStatusQuo: boolean };
  reversibilityClass: ReversibilityClass;
  validity: Validity;
  hasBarbell: boolean;
  /** `active` without an Actual Outcome and 14 or more days since the last Check-in (or the commitment). */
  checkinDue: boolean;
  /** Reevaluation Alert (D8): only a code, never the justification or dates. */
  reevaluation: ReevaluationBadge;
}

// Read-only: the repositories require a Clock but reads do not use it.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

/**
 * In-progress Decisions (`active`/`pending_review`), from newest to oldest. `clock` sets the "now"
 * for the due Check-in (`pending_review` never is: D3 of `checkin-reminders`).
 */
export async function listActiveDecisions(db: SqlDatabase, clock: Clock): Promise<ActiveDecisionSummary[]> {
  const now = clock.now().getTime();
  const decisions = createDecisionRepository(db, READ_ONLY_CLOCK);
  const options = createOptionRepository(db, READ_ONLY_CLOCK);
  const assumptions = createAssumptionRepository(db, READ_ONLY_CLOCK);
  const dilemmas = createDilemmaRepository(db, READ_ONLY_CLOCK);
  const reviews = createBlindReviewRepository(db, READ_ONLY_CLOCK);
  const reevaluations = createReevaluationRepository(db, READ_ONLY_CLOCK);

  const records = await decisions.listByStatus(ACTIVE_DECISION_STATUSES);
  const summaries: ActiveDecisionSummary[] = [];
  for (const decision of records) {
    const option = await options.getById(decision.chosenOptionId);
    const states = (await assumptions.listByDecision(decision.id)).map(({ weight, state }) => ({ weight, state }));
    const validity = deriveValidity(states);
    let reevaluation: ReevaluationBadge = 'none';
    if (validity === 'stale' && (await reviews.getByDecision(decision.id))?.recordedAt == null) {
      const last = await reevaluations.lastAction(decision.id);
      reevaluation = last === 'maintain' ? 'maintained' : last === 'reopen' ? 'reopened' : 'pending';
    }
    summaries.push({
      id: decision.id,
      dilemmaText: (await dilemmas.getById(decision.dilemmaId))?.text ?? '',
      chosenOption: { description: option?.description ?? '', isStatusQuo: option?.isStatusQuo ?? false },
      reversibilityClass: decision.reversibilityClass,
      validity,
      hasBarbell: decision.barbellSafe !== null,
      checkinDue: (await isReminderEligible(db, decision, now)) && isCheckinDue(await loadCheckinAnchor(db, decision), now),
      reevaluation,
    });
  }
  return summaries;
}

/** Count per Validity (integers) for the filter row. */
type WithValidity = { validity: Validity };

export function countByValidity(items: readonly WithValidity[]): Record<Validity, number> {
  const counts = Object.fromEntries(VALIDITY_VALUES.map((v) => [v, 0])) as Record<Validity, number>;
  for (const item of items) counts[item.validity] += 1;
  return counts;
}
