/**
 * Local Check-in reminders (`checkin-reminders`, D3/D4/D6/D7; no React). Every `active` Decision
 * without an Actual Outcome has a `checkin-<id>` notification at the next multiple of 14 days from
 * its anchor (last Check-in or commitment). All scheduling goes through `src/notifications`; the
 * text is an i18n template (never user content) and `data` only carries `kind` and the numeric id.
 */
import {
  createBlindReviewRepository,
  createCheckinRepository,
  createDecisionRepository,
  type DecisionRecord,
  type SqlDatabase,
} from '@/db';
import { i18n } from '@/i18n';
import type { Clock } from '@/lib/clock';
import {
  getNotificationScheduler,
  type NotificationPermission,
  type NotificationScheduler,
  type ScheduleRequest,
} from '@/notifications';

import { CHECKIN_INTERVAL_DAYS, checkinAnchor, nextCheckinReminderAt } from './checkinSchedule';

/** Prefix of Check-in reminder ids; the sync never touches other ids. */
export const CHECKIN_REMINDER_PREFIX = 'checkin-';
/** Android channel for Check-in reminders. */
export const CHECKIN_CHANNEL_ID = 'checkin';

export const checkinReminderId = (decisionId: number): string => `${CHECKIN_REMINDER_PREFIX}${decisionId}`;

// Reads do not use the clock; the repositories require it in their constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

/**
 * D3: only `active` Decisions without a recorded Actual Outcome get a reminder and a due mark.
 * D7 of `blind-review-record`: not if their Blind Review is already due either
 * (`now >= scheduledFor`): it is already "Pending review" even if its `status` is still `active`.
 */
export async function isReminderEligible(db: SqlDatabase, decision: DecisionRecord, now: number): Promise<boolean> {
  if (decision.status !== 'active') return false;
  const review = await createBlindReviewRepository(db, READ_ONLY_CLOCK).getByDecision(decision.id);
  if (!review) return true;
  return review.recordedAt === null && now < review.scheduledFor;
}

/** D2: anchor of the Decision's schedule (last Check-in or commitment). */
export async function loadCheckinAnchor(db: SqlDatabase, decision: DecisionRecord): Promise<number> {
  const last = await createCheckinRepository(db, READ_ONLY_CLOCK).lastCompletedAt(decision.id);
  return checkinAnchor(decision.committedAt, last);
}

/** Notification request for a Decision (D4): i18n template in the active language, no content. */
export function buildCheckinReminder(decisionId: number, fireAt: number): ScheduleRequest {
  return {
    id: checkinReminderId(decisionId),
    fireAt,
    title: i18n.t('reminders.checkin.title'),
    body: i18n.t('reminders.checkin.body', { days: CHECKIN_INTERVAL_DAYS }),
    data: { kind: 'checkin', decisionId },
    channel: { id: CHECKIN_CHANNEL_ID, name: i18n.t('reminders.channel.checkin') },
  };
}

/**
 * D7: accepts only `{ kind: 'checkin', decisionId }` with `decisionId` a safe integer > 0 and
 * returns the id; anything else (another `kind`, text, decimals, negatives) → `null` (no navigation).
 */
export function parseCheckinReminderData(data: unknown): number | null {
  if (typeof data !== 'object' || data === null) return null;
  const { kind, decisionId } = data as { kind?: unknown; decisionId?: unknown };
  if (kind !== 'checkin') return null;
  if (typeof decisionId !== 'number' || !Number.isSafeInteger(decisionId) || decisionId <= 0) return null;
  return decisionId;
}

const isCheckinReminderId = (id: string): boolean => id.startsWith(CHECKIN_REMINDER_PREFIX);

// Multi-line signature: the UI literal guard works per line and mistakes `>(...)<` for JSX.
async function cancelCheckinReminders(
  scheduler: NotificationScheduler,
  keep: ReadonlySet<string>,
): Promise<void> {
  for (const id of await scheduler.listScheduledIds()) {
    if (isCheckinReminderId(id) && !keep.has(id)) await scheduler.cancel(id);
  }
}

async function runSync(db: SqlDatabase, clock: Clock, scheduler: NotificationScheduler): Promise<NotificationPermission> {
  const now = clock.now().getTime();
  const decisions = await createDecisionRepository(db, READ_ONLY_CLOCK).listByStatus(['active']);
  const eligible: DecisionRecord[] = [];
  for (const decision of decisions) {
    if (await isReminderEligible(db, decision, now)) eligible.push(decision);
  }

  if (eligible.length === 0) {
    // Without eligible Decisions the permission is never requested.
    await cancelCheckinReminders(scheduler, new Set());
    return scheduler.getPermission();
  }

  let permission = await scheduler.getPermission();
  if (permission === 'undetermined') permission = await scheduler.requestPermission();
  if (permission !== 'granted') {
    await cancelCheckinReminders(scheduler, new Set());
    return permission;
  }

  const keep = new Set<string>();
  for (const decision of eligible) {
    const anchor = await loadCheckinAnchor(db, decision);
    const request = buildCheckinReminder(decision.id, nextCheckinReminderAt(anchor, now));
    await scheduler.scheduleAt(request);
    keep.add(request.id);
  }
  await cancelCheckinReminders(scheduler, keep);
  return permission;
}

// Module-level queue: two syncs never interleave (e.g. startup and Active focus).
let queue: Promise<unknown> = Promise.resolve();

/**
 * Syncs the Check-in reminders (D6), idempotent and serialized: without eligible ones it cancels
 * the `checkin-*` (without requesting permission); with an `undetermined` permission it requests
 * it; without `granted` it cancels the `checkin-*`; with `granted` it schedules one per eligible
 * Decision and cancels the leftovers. Never touches ids without the `checkin-` prefix. Returns the
 * resulting permission, or `null` if something failed (never throws or logs content: in
 * development, only a code).
 */
export function syncCheckinReminders(
  db: SqlDatabase,
  clock: Clock,
  scheduler: NotificationScheduler = getNotificationScheduler(),
): Promise<NotificationPermission | null> {
  const run = queue.then(() => runSync(db, clock, scheduler));
  const result = run.catch(() => {
    if (__DEV__) {
      console.warn('[reminders] checkin_sync_failed');
    }
    return null;
  });
  queue = result;
  return result;
}
