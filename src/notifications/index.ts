// Registry of the local notifications scheduler (no React). See `scheduler.ts`.
import { noopNotificationScheduler, type NotificationScheduler } from './scheduler';

export {
  noopNotificationScheduler,
  type NotificationData,
  type NotificationPermission,
  type NotificationScheduler,
  type ScheduleRequest,
} from './scheduler';

let current: NotificationScheduler = noopNotificationScheduler;

/** The active scheduler (by default, the no-op adapter). */
export function getNotificationScheduler(): NotificationScheduler {
  return current;
}

/** Replaces the active scheduler (the real adapter at startup, or a fake one in tests). */
export function setNotificationScheduler(scheduler: NotificationScheduler): void {
  current = scheduler;
}
