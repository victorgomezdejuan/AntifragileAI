// In-memory fake scheduler. Tests only: never imported from app code.
import type { NotificationPermission, NotificationScheduler, ScheduleRequest } from '../scheduler';

export type FakeNotificationScheduler = NotificationScheduler & {
  /** Simulates scheduling a notification with that id (no data: e.g. from another feature). */
  schedule(id: string): void;
  /** Ids currently scheduled. */
  scheduled(): string[];
  /** Requests currently scheduled with `scheduleAt` (those from `schedule(id)` do not appear). */
  requests(): ScheduleRequest[];
  /** Sets the current permission. */
  setPermission(permission: NotificationPermission): void;
  /** Result of `requestPermission` when the permission is `undetermined` (default `granted`). */
  setRequestOutcome(permission: 'granted' | 'denied'): void;
  /** Number of times the permission has been requested. */
  permissionRequests(): number;
  /** Simulates the user tapping a notification with that data (app open or in the background). */
  emitResponse(data: unknown): void;
  /** Sets the notification that "opened the app" (cold start). */
  setLastResponse(data: unknown): void;
};

export function createFakeNotificationScheduler(
  initialPermission: NotificationPermission = 'granted',
): FakeNotificationScheduler {
  const entries = new Map<string, ScheduleRequest | null>();
  const listeners = new Set<(data: unknown) => void>();
  let permission = initialPermission;
  let outcome: 'granted' | 'denied' = 'granted';
  let asked = 0;
  let lastResponse: unknown = null;

  return {
    schedule: (id) => {
      entries.set(id, null);
    },
    scheduled: () => [...entries.keys()],
    requests: () => [...entries.values()].filter((entry): entry is ScheduleRequest => entry !== null),
    setPermission: (next) => {
      permission = next;
    },
    setRequestOutcome: (next) => {
      outcome = next;
    },
    permissionRequests: () => asked,
    emitResponse: (data) => {
      for (const listener of [...listeners]) listener(data);
    },
    setLastResponse: (data) => {
      lastResponse = data;
    },
    cancelAll: async () => {
      entries.clear();
    },
    getPermission: async () => permission,
    requestPermission: async () => {
      asked += 1;
      if (permission === 'undetermined') permission = outcome;
      return permission;
    },
    scheduleAt: async (request) => {
      entries.delete(request.id);
      entries.set(request.id, { ...request, data: { ...request.data }, channel: { ...request.channel } });
    },
    cancel: async (id) => {
      entries.delete(id);
    },
    listScheduledIds: async () => [...entries.keys()],
    addResponseListener: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getLastResponseData: async () => {
      const data = lastResponse;
      lastResponse = null;
      return data;
    },
  };
}
