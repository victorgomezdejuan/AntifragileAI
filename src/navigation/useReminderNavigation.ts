import { router } from 'expo-router';
import { useEffect } from 'react';

import { getNotificationScheduler } from '@/notifications';
import { parseReviewReminderData } from '@/review';
import { parseCheckinReminderData } from '@/tracking';

/** Dispatches by `kind`: Check-in → `/checkin/[id]`, Review → `/blind-review/[id]`; anything else is ignored. */
function openReminder(data: unknown): void {
  const checkinId = parseCheckinReminderData(data);
  if (checkinId !== null) {
    router.push({ pathname: '/checkin/[id]', params: { id: String(checkinId) } });
    return;
  }
  const reviewId = parseReviewReminderData(data);
  if (reviewId !== null) {
    router.push({ pathname: '/blind-review/[id]', params: { id: String(reviewId) } });
  }
}

/**
 * Opens a reminder's screen when it is tapped (`checkin-reminders` D7, `review-reminder` D5). A
 * single hook for all reminders: `getLastResponseData()` is consumed once, so two independent
 * hooks would clash on a cold start. With `enabled` (database ready and disclaimer accepted) it
 * reads once the notification that opened the app and listens for the following ones; invalid data
 * is ignored. A Decision that is no longer eligible shows the target screen's "not available" state.
 */
export function useReminderNavigation(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const scheduler = getNotificationScheduler();
    scheduler.getLastResponseData().then(
      (data) => {
        if (active) openReminder(data);
      },
      () => undefined,
    );
    const unsubscribe = scheduler.addResponseListener(openReminder);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [enabled]);
}
