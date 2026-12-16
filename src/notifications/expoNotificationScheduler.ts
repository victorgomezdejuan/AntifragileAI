/**
 * Real `NotificationScheduler` adapter (`checkin-reminders`, D5): the **only** import of
 * `expo-notifications` in the app (guarded by `notifications-boundaries.test.ts`). Only local
 * notifications with a date trigger; never push tokens or network. In Jest it is replaced by a mock
 * (`jest.setup.ts`) and the tests register the fake scheduler.
 */
import {
  AndroidImportance,
  addNotificationResponseReceivedListener,
  cancelAllScheduledNotificationsAsync,
  cancelScheduledNotificationAsync,
  clearLastNotificationResponse,
  getAllScheduledNotificationsAsync,
  getLastNotificationResponse,
  getPermissionsAsync,
  IosAuthorizationStatus,
  requestPermissionsAsync,
  scheduleNotificationAsync,
  SchedulableTriggerInputTypes,
  setNotificationChannelAsync,
  setNotificationHandler,
  type NotificationPermissionsStatus,
} from 'expo-notifications';
import { Platform } from 'react-native';

import { setNotificationScheduler } from './index';
import type { NotificationPermission, NotificationScheduler } from './scheduler';

/**
 * Translates the system permission. iOS provisional also allows delivering the notification (without
 * interrupting). Android 13+ reports `denied` with `canAskAgain` before asking for the first time
 * (verified on the emulator): while the system allows asking, it is treated as `undetermined`;
 * it is only `denied` when it can no longer be requested.
 */
export function toPermission(status: NotificationPermissionsStatus): NotificationPermission {
  if (status.granted || status.ios?.status === IosAuthorizationStatus.PROVISIONAL) return 'granted';
  if (status.status === 'denied' && !status.canAskAgain) return 'denied';
  return 'undetermined';
}

// Last name applied per channel: it is set again if the language changes.
const channelNames = new Map<string, string>();

/**
 * Creates or renames the Android channel before scheduling. Best effort: if it fails (e.g. Expo Go on
 * Android rejects `setNotificationChannelAsync` with a NullPointerException when returning the channel),
 * it schedules anyway and retries on the next sync.
 */
async function ensureChannel(id: string, name: string): Promise<void> {
  if (Platform.OS !== 'android' || channelNames.get(id) === name) return;
  try {
    await setNotificationChannelAsync(id, { name, importance: AndroidImportance.DEFAULT });
    channelNames.set(id, name);
  } catch {
    // Not logged: the native module error is of no use to the user and carries no content.
  }
}

export const expoNotificationScheduler: NotificationScheduler = {
  cancelAll: () => cancelAllScheduledNotificationsAsync(),
  getPermission: async () => toPermission(await getPermissionsAsync()),
  requestPermission: async () => toPermission(await requestPermissionsAsync()),
  scheduleAt: async ({ id, fireAt, title, body, data, channel }) => {
    await ensureChannel(channel.id, channel.name);
    await cancelScheduledNotificationAsync(id);
    await scheduleNotificationAsync({
      identifier: id,
      content: { title, body, data },
      trigger: { type: SchedulableTriggerInputTypes.DATE, date: fireAt, channelId: channel.id },
    });
  },
  cancel: (id) => cancelScheduledNotificationAsync(id),
  listScheduledIds: async () => (await getAllScheduledNotificationsAsync()).map((request) => request.identifier),
  addResponseListener: (listener) => {
    const subscription = addNotificationResponseReceivedListener((response) =>
      listener(response.notification.request.content.data),
    );
    return () => subscription.remove();
  },
  getLastResponseData: async () => {
    const response = getLastNotificationResponse();
    if (!response) return null;
    // Consumed once: a remount does not reopen the same Check-in.
    clearLastNotificationResponse();
    return response.notification.request.content.data ?? null;
  },
};

let registered = false;

/**
 * Registers the real adapter as the active scheduler and sets how notifications are shown
 * with the app in the foreground (banner and list, no sound or badge). Idempotent.
 */
export function registerExpoNotificationScheduler(): void {
  if (!registered) {
    setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
    });
    registered = true;
  }
  setNotificationScheduler(expoNotificationScheduler);
}
