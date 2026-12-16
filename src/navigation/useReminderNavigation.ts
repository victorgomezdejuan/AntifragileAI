import { router } from 'expo-router';
import { useEffect } from 'react';

import { getNotificationScheduler } from '@/notifications';
import { parseReviewReminderData } from '@/review';
import { parseCheckinReminderData } from '@/tracking';

/** Despacha por `kind`: Check-in → `/checkin/[id]`, Revisión → `/blind-review/[id]`; lo demás se ignora. */
function openReminder(data: unknown): void {
  const checkinId = parseCheckinReminderData(data);
  if (checkinId !== null) {
    router.push({ pathname: '/checkin/[id]', params: { id: String(checkinId) } });
    return;
  }
  const reviewId = parseReviewReminderData(data);
  if (reviewId !== null) {
    router.push({ pathname: '/blind-review/[id]', params: { id: String(reviewId) } });
  }
}

/**
 * Abre la pantalla de un recordatorio al tocarlo (`checkin-reminders` D7, `review-reminder` D5). Un
 * único hook para todos los recordatorios: `getLastResponseData()` se consume una vez, así que dos
 * hooks independientes se pisarían en el arranque en frío. Con `enabled` (base lista y aviso
 * aceptado) lee una vez la notificación que abrió la app y escucha las siguientes; datos no válidos
 * se ignoran. Una Decisión ya no elegible muestra el "no disponible" de la pantalla de destino.
 */
export function useReminderNavigation(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const scheduler = getNotificationScheduler();
    scheduler.getLastResponseData().then(
      (data) => {
        if (active) openReminder(data);
      },
      () => undefined,
    );
    const unsubscribe = scheduler.addResponseListener(openReminder);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [enabled]);
}
