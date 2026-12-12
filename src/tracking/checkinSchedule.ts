/**
 * Calendario del recordatorio de Check-in (`checkin-reminders`, D2). Funciones puras sobre epoch ms:
 * sin `Date`, sin reloj (el instante actual llega como dato). Intervalo en ms fijos, como la
 * Revisión a 30 días.
 */
import { DAY_MS } from '@/lib/clock';

/** Días entre Check-ins recordados. */
export const CHECKIN_INTERVAL_DAYS = 14;
/** 14 días en ms fijos. */
export const CHECKIN_INTERVAL_MS = CHECKIN_INTERVAL_DAYS * DAY_MS;

/** Ancla: el último Check-in completado o, si no hubo ninguno, el compromiso. */
export function checkinAnchor(committedAt: number, lastCheckinAt: number | null): number {
  return lastCheckinAt ?? committedAt;
}

/** Pendiente ⇔ han pasado al menos 14 días desde el ancla. */
export function isCheckinDue(anchor: number, now: number): boolean {
  return now >= anchor + CHECKIN_INTERVAL_MS;
}

/**
 * Próximo disparo: `anchor + k·14 d` con el menor `k ≥ 1` estrictamente posterior a `now` (si el
 * recordatorio se ignora, vuelve a avisar cada 14 días).
 */
export function nextCheckinReminderAt(anchor: number, now: number): number {
  const elapsed = now - anchor;
  const k = elapsed < CHECKIN_INTERVAL_MS ? 1 : Math.floor(elapsed / CHECKIN_INTERVAL_MS) + 1;
  return anchor + k * CHECKIN_INTERVAL_MS;
}
