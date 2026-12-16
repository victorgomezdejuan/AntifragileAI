/**
 * Single gateway to local notifications (`delete-all-data` D2, `checkin-reminders` D5). Every
 * feature that schedules or cancels notifications does so through this interface; `expo-notifications`
 * is imported only in its adapter (`expoNotificationScheduler.ts`). No remote push or network.
 */

/** System permission to show notifications. */
export type NotificationPermission = 'granted' | 'denied' | 'undetermined';

/** Data attached to a notification: only codes and ids, never user content. */
export type NotificationData = Record<string, string | number | boolean>;

/** Request for a local notification scheduled for an instant. */
export interface ScheduleRequest {
  /** Stable identifier (e.g. `checkin-12`); scheduling the same id again replaces it. */
  id: string;
  /** Fire instant, epoch ms (computed with `Clock`). */
  fireAt: number;
  /** i18n template: never user text (it is visible on the lock screen). */
  title: string;
  body: string;
  data: NotificationData;
  /** Android channel (translated name); iOS ignores it. */
  channel: { id: string; name: string };
}

export interface NotificationScheduler {
  /** Cancels all local notifications scheduled by the app. */
  cancelAll(): Promise<void>;
  /** Current permission, without asking. */
  getPermission(): Promise<NotificationPermission>;
  /** Requests the permission from the system (if already decided, returns the current one). */
  requestPermission(): Promise<NotificationPermission>;
  /** Schedules (or replaces, if the id exists) a notification for `fireAt`. */
  scheduleAt(request: ScheduleRequest): Promise<void>;
  /** Cancels the notification scheduled with that id (no effect if it does not exist). */
  cancel(id: string): Promise<void>;
  /** Ids currently scheduled. */
  listScheduledIds(): Promise<string[]>;
  /** Listens for responses (the user taps a notification); returns the function to stop listening. */
  addResponseListener(listener: (data: unknown) => void): () => void;
  /** Data of the notification that opened the app (cold start), only once; `null` if none. */
  getLastResponseData(): Promise<unknown>;
}

/** Default adapter (no `expo-notifications`): undecided permission and everything a no-op. */
export const noopNotificationScheduler: NotificationScheduler = {
  cancelAll: async () => undefined,
  getPermission: async () => 'undetermined',
  requestPermission: async () => 'undetermined',
  scheduleAt: async () => undefined,
  cancel: async () => undefined,
  listScheduledIds: async () => [],
  addResponseListener: () => () => undefined,
  getLastResponseData: async () => null,
};
