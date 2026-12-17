/**
 * Deleting a single Decision (`decision-delete`, D1–D9). Hard delete of the Decision **and its
 * Dilemma** in one transaction through the guarded `dilemmaRepository.deleteCommittedByDecision`
 * (status in the `WHERE`): FK cascades remove Options, Facts, explanation cache, Assumptions and
 * their changes, Check-ins, Blind Review and the Decision's `reevaluation` rows, so no `committed`
 * Dilemma is left without a Decision. No migration, no trigger change, no crisis gate (no new text),
 * no beta event. Errors carry only a code and an id.
 */
import {
  createDecisionRepository,
  createDilemmaRepository,
  withTransaction,
  type SqlDatabase,
} from '@/db';
import type { Clock } from '@/lib/clock';
import { getNotificationScheduler, type NotificationScheduler } from '@/notifications';
import { reviewReminderId } from '@/review';
import { checkinReminderId } from '@/tracking';

import { HistoryError } from './errors';

/**
 * D8: non-safe-integer id → `not_found`; in **one** transaction: missing Decision → `not_found`;
 * guarded delete did not write → `state_conflict`. After the commit (D6), best-effort cancellation
 * of `checkin-<id>` and `review-<id>`: a failure never fails the deletion (the next reminder sync
 * cancels ids of nonexistent Decisions anyway).
 */
export async function deleteDecision(
  db: SqlDatabase,
  clock: Clock,
  decisionId: number,
  scheduler: NotificationScheduler = getNotificationScheduler(),
): Promise<void> {
  if (!Number.isSafeInteger(decisionId)) throw new HistoryError('not_found', decisionId);
  const decisions = createDecisionRepository(db, clock);
  const dilemmas = createDilemmaRepository(db, clock);
  await withTransaction(db, async () => {
    if (!(await decisions.getById(decisionId))) throw new HistoryError('not_found', decisionId);
    if (!(await dilemmas.deleteCommittedByDecision(decisionId))) throw new HistoryError('state_conflict', decisionId);
  });
  for (const id of [checkinReminderId(decisionId), reviewReminderId(decisionId)]) {
    try {
      await scheduler.cancel(id);
    } catch {
      // Best effort (D6): code only, never content.
      if (__DEV__) console.warn('[history] reminder_cancel_failed');
    }
  }
}
