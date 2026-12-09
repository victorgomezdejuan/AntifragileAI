// Planificador falso en memoria. Solo tests: nunca se importa desde código de la app.
import type { NotificationScheduler } from '../scheduler';

export type FakeNotificationScheduler = NotificationScheduler & {
  /** Simula programar una notificación con ese id. */
  schedule(id: string): void;
  /** Ids programados ahora mismo. */
  scheduled(): string[];
};

export function createFakeNotificationScheduler(): FakeNotificationScheduler {
  const ids = new Set<string>();
  return {
    schedule: (id) => {
      ids.add(id);
    },
    scheduled: () => [...ids],
    cancelAll: async () => {
      ids.clear();
    },
  };
}
