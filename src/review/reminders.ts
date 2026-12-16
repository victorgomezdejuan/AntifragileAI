/**
 * Local Blind Review reminders (`review-reminder`, D1–D4; no React). Every Decision with an
 * unrecorded Review (`REVIEWABLE_STATUSES`, reverted ones too) has a `review-<id>` notification at
 * its exact `blind_review.scheduled_for` (same boundary as `isReviewAvailable`).
 * All scheduling goes through `src/notifications`; the text is an i18n template (never user
 * content) and `data` only carries `kind` and the numeric id.
 */
import { createBlindReviewRepository, createDecisionRepository, type SqlDatabase } from '@/db';
import { i18n } from '@/i18n';
import type { Clock } from '@/lib/clock';
import {
  getNotificationScheduler,
  type NotificationPermission,
  type NotificationScheduler,
  type ScheduleRequest,
} from '@/notifications';

import { READ_ONLY_CLOCK, REVIEWABLE_STATUSES } from './blindReview';

/** Prefix of Review reminder ids; the sync never touches other ids. */
export const REVIEW_REMINDER_PREFIX = 'review-';
/** Android channel for Review reminders. */
export const REVIEW_CHANNEL_ID = 'review';
/** Days quoted in the notification body (the Review arrives after 30 days). */
const REVIEW_REMINDER_DAYS = 30;

export const reviewReminderId = (decisionId: number): string => `${REVIEW_REMINDER_PREFIX}${decisionId}`;

/** Notification request for a Review (D1): i18n template in the active language, no content. */
export function buildReviewReminder(decisionId: number, fireAt: number): ScheduleRequest {
  return {
    id: reviewReminderId(decisionId),
    fireAt,
    title: i18n.t('reminders.review.title'),
    body: i18n.t('reminders.review.body', { days: REVIEW_REMINDER_DAYS }),
    data: { kind: 'review', decisionId },
    channel: { id: REVIEW_CHANNEL_ID, name: i18n.t('reminders.channel.review') },
  };
}

/**
 * D5: accepts only `{ kind: 'review', decisionId }` with `decisionId` a safe integer > 0 and returns
 * the id; anything else (another `kind`, text, decimals, negatives) → `null` (no navigation).
 */
export function parseReviewReminderData(data: unknown): number | null {
  if (typeof data !== 'object' || data === null) return null;
  const { kind, decisionId } = data as { kind?: unknown; decisionId?: unknown };
  if (kind !== 'review') return null;
  if (typeof decisionId !== 'number' || !Number.isSafeInteger(decisionId) || decisionId <= 0) return null;
  return decisionId;
}

const isReviewReminderId = (id: string): boolean => id.startsWith(REVIEW_REMINDER_PREFIX);

// Multi-line signature: the UI literal guard works per line and mistakes `>(...)<` for JSX.
async function cancelReviewReminders(
  scheduler: NotificationScheduler,
  keep: ReadonlySet<string>,
): Promise<void> {
  for (const id of await scheduler.listScheduledIds()) {
    if (isReviewReminderId(id) && !keep.has(id)) await scheduler.cancel(id);
  }
}

interface EligibleReview {
  decisionId: number;
  scheduledFor: number;
}

/** D3: Decisions in `REVIEWABLE_STATUSES` whose Blind Review has no Actual Outcome yet. */
async function listEligible(db: SqlDatabase): Promise<EligibleReview[]> {
  const decisions = await createDecisionRepository(db, READ_ONLY_CLOCK).listByStatus([...REVIEWABLE_STATUSES]);
  const reviews = createBlindReviewRepository(db, READ_ONLY_CLOCK);
  const eligible: EligibleReview[] = [];
  for (const decision of decisions) {
    const review = await reviews.getByDecision(decision.id);
    if (review && review.recordedAt === null) eligible.push({ decisionId: decision.id, scheduledFor: review.scheduledFor });
  }
  return eligible;
}

async function runSync(db: SqlDatabase, clock: Clock, scheduler: NotificationScheduler): Promise<NotificationPermission> {
  const now = clock.now().getTime();
  const eligible = await listEligible(db);
  // D3: overdue ones are not rescheduled, but their id is kept if still scheduled.
  const keep = new Set(eligible.map((review) => reviewReminderId(review.decisionId)));
  const future = eligible.filter((review) => review.scheduledFor > now);

  if (future.length === 0) {
    // Without future Reviews the permission is never requested.
    await cancelReviewReminders(scheduler, keep);
    return scheduler.getPermission();
  }

  let permission = await scheduler.getPermission();
  if (permission === 'undetermined') permission = await scheduler.requestPermission();
  if (permission !== 'granted') {
    await cancelReviewReminders(scheduler, new Set());
    return permission;
  }

  for (const review of future) {
    await scheduler.scheduleAt(buildReviewReminder(review.decisionId, review.scheduledFor));
  }
  await cancelReviewReminders(scheduler, keep);
  return permission;
}

// Module-level queue: two syncs never interleave (e.g. startup and Review focus).
let queue: Promise<unknown> = Promise.resolve();

/**
 * Syncs the Review reminders (D4), idempotent and serialized: without future Reviews it cancels the
 * `review-*` of non-eligible Decisions (without requesting permission); with an `undetermined`
 * permission it requests it; without `granted` it cancels the `review-*`; with `granted` it schedules
 * one per future Review at its `scheduled_for` and cancels those of non-eligible Decisions. Never
 * touches ids without the `review-` prefix. Returns the resulting permission, or `null` if something
 * failed (never throws or logs content: in development, only a code).
 */
export function syncReviewReminders(
  db: SqlDatabase,
  clock: Clock,
  scheduler: NotificationScheduler = getNotificationScheduler(),
): Promise<NotificationPermission | null> {
  const run = queue.then(() => runSync(db, clock, scheduler));
  const result = run.catch(() => {
    if (__DEV__) {
      console.warn('[review] reminder_sync_failed');
    }
    return null;
  });
  queue = result;
  return result;
}
