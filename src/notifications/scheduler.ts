/**
 * Puerta única a las notificaciones locales (`delete-all-data`, D2). Toda feature que programe o
 * cancele notificaciones lo hace a través de esta interfaz; `expo-notifications` se importará solo
 * en su adaptador (lo aportarán `checkin-reminders`/`review-reminder`).
 */
export interface NotificationScheduler {
  /** Cancela todas las notificaciones locales programadas por la app. */
  cancelAll(): Promise<void>;
}

/** Adaptador por defecto: hoy ninguna feature programa notificaciones, así que no hay nada que cancelar. */
export const noopNotificationScheduler: NotificationScheduler = {
  cancelAll: async () => undefined,
};
