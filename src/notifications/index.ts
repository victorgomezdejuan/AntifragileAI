// Registro del planificador de notificaciones locales (sin React). Ver `scheduler.ts`.
import { noopNotificationScheduler, type NotificationScheduler } from './scheduler';

export {
  noopNotificationScheduler,
  type NotificationData,
  type NotificationPermission,
  type NotificationScheduler,
  type ScheduleRequest,
} from './scheduler';

let current: NotificationScheduler = noopNotificationScheduler;

/** El planificador activo (por defecto, el adaptador sin efecto). */
export function getNotificationScheduler(): NotificationScheduler {
  return current;
}

/** Sustituye el planificador activo (adaptador real al arrancar, o uno falso en tests). */
export function setNotificationScheduler(scheduler: NotificationScheduler): void {
  current = scheduler;
}
