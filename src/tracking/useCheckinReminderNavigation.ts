import { router } from 'expo-router';
import { useEffect } from 'react';

import { getNotificationScheduler } from '@/notifications';

import { parseCheckinReminderData } from './reminders';

function openCheckin(data: unknown): void {
  const id = parseCheckinReminderData(data);
  if (id === null) return;
  router.push({ pathname: '/checkin/[id]', params: { id: String(id) } });
}

/**
 * Abre el Check-in al tocar un recordatorio (`checkin-reminders`, D7). Con `enabled` (base lista y
 * aviso aceptado) lee una vez la notificación que abrió la app (arranque en frío) y escucha las
 * siguientes; datos no válidos se ignoran. Una Decisión ya no elegible muestra el "no disponible"
 * del propio Check-in.
 */
export function useCheckinReminderNavigation(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const scheduler = getNotificationScheduler();
    scheduler.getLastResponseData().then(
      (data) => {
        if (active) openCheckin(data);
      },
      () => undefined,
    );
    const unsubscribe = scheduler.addResponseListener(openCheckin);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [enabled]);
}
