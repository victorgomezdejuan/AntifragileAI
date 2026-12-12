/**
 * Calendario de la Revisión a Ciegas (`blind-review-record`, D3; funciones puras, sin React ni
 * base). La disponibilidad se **deriva** de `scheduled_for` (sellado al comprometer:
 * `committed_at + 30·DAY_MS`) y del "ahora" del Reloj, nunca de `decision.status`. Sin límite
 * posterior: la revisión tardía siempre está disponible.
 */
import { DAY_MS } from '@/lib/clock';

/** Disponible ⇔ sin Resultado Real y `now >= scheduledFor` (día 30 exacto incluido). */
export function isReviewAvailable(scheduledFor: number, recordedAt: number | null, now: number): boolean {
  return recordedAt === null && now >= scheduledFor;
}

/** Días enteros que faltan (`ceil`); 0 o menos si ya está disponible. */
export function daysUntilAvailable(scheduledFor: number, now: number): number {
  return Math.ceil((scheduledFor - now) / DAY_MS);
}

/** Día desde el compromiso (`floor`, entero): el día 30 es el primero disponible. */
export function dayNumber(committedAt: number, now: number): number {
  return Math.floor((now - committedAt) / DAY_MS);
}
