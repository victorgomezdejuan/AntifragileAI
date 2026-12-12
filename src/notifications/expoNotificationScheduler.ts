/**
 * Adaptador real de `NotificationScheduler` (`checkin-reminders`, D5): **único** import de
 * `expo-notifications` en la app (lo vigila `notifications-boundaries.test.ts`). Solo notificaciones
 * locales con trigger de fecha; nunca tokens de push ni red. En Jest se sustituye por un mock
 * (`jest.setup.ts`) y los tests registran el planificador falso.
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
 * Traduce el permiso del sistema. iOS provisional también permite entregar la notificación (sin
 * interrumpir). Android 13+ informa `denied` con `canAskAgain` antes de preguntar por primera vez
 * (verificado en el emulador): mientras el sistema permita preguntar, se trata como `undetermined`;
 * solo es `denied` cuando ya no se puede volver a pedir.
 */
export function toPermission(status: NotificationPermissionsStatus): NotificationPermission {
  if (status.granted || status.ios?.status === IosAuthorizationStatus.PROVISIONAL) return 'granted';
  if (status.status === 'denied' && !status.canAskAgain) return 'denied';
  return 'undetermined';
}

// Último nombre aplicado por canal: se vuelve a fijar si cambia el idioma.
const channelNames = new Map<string, string>();

/**
 * Crea o renombra el canal de Android antes de programar. Best effort: si falla (p. ej. Expo Go en
 * Android rechaza `setNotificationChannelAsync` con un NullPointerException al devolver el canal),
 * se programa igualmente y se reintenta en la siguiente sincronización.
 */
async function ensureChannel(id: string, name: string): Promise<void> {
  if (Platform.OS !== 'android' || channelNames.get(id) === name) return;
  try {
    await setNotificationChannelAsync(id, { name, importance: AndroidImportance.DEFAULT });
    channelNames.set(id, name);
  } catch {
    // Sin registrar: el error del módulo nativo no aporta nada al usuario y no lleva contenido.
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
    // Se consume una vez: un re-montaje no vuelve a abrir el mismo Check-in.
    clearLastNotificationResponse();
    return response.notification.request.content.data ?? null;
  },
};

let registered = false;

/**
 * Registra el adaptador real como planificador activo y fija cómo se muestran las notificaciones
 * con la app en primer plano (banner y lista, sin sonido ni insignia). Idempotente.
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
