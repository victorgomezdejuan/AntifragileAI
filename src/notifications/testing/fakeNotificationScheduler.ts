// Planificador falso en memoria. Solo tests: nunca se importa desde código de la app.
import type { NotificationPermission, NotificationScheduler, ScheduleRequest } from '../scheduler';

export type FakeNotificationScheduler = NotificationScheduler & {
  /** Simula programar una notificación con ese id (sin datos: p. ej. de otra feature). */
  schedule(id: string): void;
  /** Ids programados ahora mismo. */
  scheduled(): string[];
  /** Peticiones programadas ahora mismo con `scheduleAt` (las de `schedule(id)` no aparecen). */
  requests(): ScheduleRequest[];
  /** Fija el permiso actual. */
  setPermission(permission: NotificationPermission): void;
  /** Resultado de `requestPermission` cuando el permiso está `undetermined` (por defecto `granted`). */
  setRequestOutcome(permission: 'granted' | 'denied'): void;
  /** Veces que se ha pedido el permiso. */
  permissionRequests(): number;
  /** Simula que el usuario toca una notificación con esos datos (app abierta o en segundo plano). */
  emitResponse(data: unknown): void;
  /** Fija la notificación que "abrió la app" (arranque en frío). */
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
