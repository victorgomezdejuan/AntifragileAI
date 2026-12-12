/**
 * Puerta única a las notificaciones locales (`delete-all-data` D2, `checkin-reminders` D5). Toda
 * feature que programe o cancele notificaciones lo hace a través de esta interfaz; `expo-notifications`
 * se importa solo en su adaptador (`expoNotificationScheduler.ts`). Sin push remoto ni red.
 */

/** Permiso del sistema para mostrar notificaciones. */
export type NotificationPermission = 'granted' | 'denied' | 'undetermined';

/** Datos adjuntos a una notificación: solo códigos e ids, nunca contenido del usuario. */
export type NotificationData = Record<string, string | number | boolean>;

/** Petición de notificación local programada para un instante. */
export interface ScheduleRequest {
  /** Identificador estable (p. ej. `checkin-12`); programar de nuevo el mismo id lo sustituye. */
  id: string;
  /** Instante de disparo, epoch ms (calculado con `Clock`). */
  fireAt: number;
  /** Plantilla i18n: nunca texto del usuario (se ve en la pantalla de bloqueo). */
  title: string;
  body: string;
  data: NotificationData;
  /** Canal de Android (nombre traducido); iOS lo ignora. */
  channel: { id: string; name: string };
}

export interface NotificationScheduler {
  /** Cancela todas las notificaciones locales programadas por la app. */
  cancelAll(): Promise<void>;
  /** Permiso actual, sin preguntar. */
  getPermission(): Promise<NotificationPermission>;
  /** Pide el permiso al sistema (si ya está decidido, devuelve el actual). */
  requestPermission(): Promise<NotificationPermission>;
  /** Programa (o sustituye, si el id existe) una notificación para `fireAt`. */
  scheduleAt(request: ScheduleRequest): Promise<void>;
  /** Cancela la notificación programada con ese id (sin efecto si no existe). */
  cancel(id: string): Promise<void>;
  /** Ids programados ahora mismo. */
  listScheduledIds(): Promise<string[]>;
  /** Escucha las respuestas (el usuario toca una notificación); devuelve la función para dejar de escuchar. */
  addResponseListener(listener: (data: unknown) => void): () => void;
  /** Datos de la notificación que abrió la app (arranque en frío), una sola vez; `null` si ninguna. */
  getLastResponseData(): Promise<unknown>;
}

/** Adaptador por defecto (sin `expo-notifications`): permiso sin decidir y todo sin efecto. */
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
