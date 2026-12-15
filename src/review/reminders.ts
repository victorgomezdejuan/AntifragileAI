/**
 * Recordatorios locales de la Revisión a Ciegas (`review-reminder`, D1–D4; sin React). Cada Decisión
 * con la Revisión sin registrar (`REVIEWABLE_STATUSES`, también Revertidas) tiene una notificación
 * `review-<id>` en su `blind_review.scheduled_for` exacto (misma frontera que `isReviewAvailable`).
 * Toda programación pasa por `src/notifications`; el texto es plantilla i18n (nunca contenido del
 * usuario) y `data` solo lleva `kind` y el id numérico.
 */
import { createBlindReviewRepository, createDecisionRepository, type SqlDatabase } from '@/db';
import { i18n } from '@/i18n';
import type { Clock } from '@/lib/clock';
import {
  getNotificationScheduler,
  type NotificationPermission,
  type NotificationScheduler,
  type ScheduleRequest,
} from '@/notifications';

import { READ_ONLY_CLOCK, REVIEWABLE_STATUSES } from './blindReview';

/** Prefijo de los ids de recordatorio de Revisión; la sincronización nunca toca otros ids. */
export const REVIEW_REMINDER_PREFIX = 'review-';
/** Canal de Android de los recordatorios de Revisión. */
export const REVIEW_CHANNEL_ID = 'review';
/** Días que se citan en el cuerpo de la notificación (la Revisión llega a los 30 días). */
const REVIEW_REMINDER_DAYS = 30;

export const reviewReminderId = (decisionId: number): string => `${REVIEW_REMINDER_PREFIX}${decisionId}`;

/** Petición de notificación de una Revisión (D1): plantilla i18n del idioma activo, sin contenido. */
export function buildReviewReminder(decisionId: number, fireAt: number): ScheduleRequest {
  return {
    id: reviewReminderId(decisionId),
    fireAt,
    title: i18n.t('reminders.review.title'),
    body: i18n.t('reminders.review.body', { days: REVIEW_REMINDER_DAYS }),
    data: { kind: 'review', decisionId },
    channel: { id: REVIEW_CHANNEL_ID, name: i18n.t('reminders.channel.review') },
  };
}

/**
 * D5: acepta solo `{ kind: 'review', decisionId }` con `decisionId` entero seguro > 0 y devuelve el
 * id; cualquier otra cosa (otro `kind`, texto, decimales, negativos) → `null` (no se navega).
 */
export function parseReviewReminderData(data: unknown): number | null {
  if (typeof data !== 'object' || data === null) return null;
  const { kind, decisionId } = data as { kind?: unknown; decisionId?: unknown };
  if (kind !== 'review') return null;
  if (typeof decisionId !== 'number' || !Number.isSafeInteger(decisionId) || decisionId <= 0) return null;
  return decisionId;
}

const isReviewReminderId = (id: string): boolean => id.startsWith(REVIEW_REMINDER_PREFIX);

// Firma en varias líneas: la guarda de literales de UI es por línea y confunde `>(...)<` con JSX.
async function cancelReviewReminders(
  scheduler: NotificationScheduler,
  keep: ReadonlySet<string>,
): Promise<void> {
  for (const id of await scheduler.listScheduledIds()) {
    if (isReviewReminderId(id) && !keep.has(id)) await scheduler.cancel(id);
  }
}

interface EligibleReview {
  decisionId: number;
  scheduledFor: number;
}

/** D3: Decisiones en `REVIEWABLE_STATUSES` cuya Revisión a Ciegas aún no tiene Resultado Real. */
async function listEligible(db: SqlDatabase): Promise<EligibleReview[]> {
  const decisions = await createDecisionRepository(db, READ_ONLY_CLOCK).listByStatus([...REVIEWABLE_STATUSES]);
  const reviews = createBlindReviewRepository(db, READ_ONLY_CLOCK);
  const eligible: EligibleReview[] = [];
  for (const decision of decisions) {
    const review = await reviews.getByDecision(decision.id);
    if (review && review.recordedAt === null) eligible.push({ decisionId: decision.id, scheduledFor: review.scheduledFor });
  }
  return eligible;
}

async function runSync(db: SqlDatabase, clock: Clock, scheduler: NotificationScheduler): Promise<NotificationPermission> {
  const now = clock.now().getTime();
  const eligible = await listEligible(db);
  // D3: las vencidas no se reprograman, pero su id se conserva si sigue programado.
  const keep = new Set(eligible.map((review) => reviewReminderId(review.decisionId)));
  const future = eligible.filter((review) => review.scheduledFor > now);

  if (future.length === 0) {
    // Sin Revisiones futuras nunca se pide el permiso.
    await cancelReviewReminders(scheduler, keep);
    return scheduler.getPermission();
  }

  let permission = await scheduler.getPermission();
  if (permission === 'undetermined') permission = await scheduler.requestPermission();
  if (permission !== 'granted') {
    await cancelReviewReminders(scheduler, new Set());
    return permission;
  }

  for (const review of future) {
    await scheduler.scheduleAt(buildReviewReminder(review.decisionId, review.scheduledFor));
  }
  await cancelReviewReminders(scheduler, keep);
  return permission;
}

// Cola en módulo: dos sincronizaciones nunca se intercalan (p. ej. arranque y foco de Revisión).
let queue: Promise<unknown> = Promise.resolve();

/**
 * Sincroniza los recordatorios de Revisión (D4), idempotente y serializada: sin Revisiones futuras
 * cancela los `review-*` de Decisiones no elegibles (sin pedir permiso); con permiso `undetermined`
 * lo pide; sin `granted` cancela los `review-*`; con `granted` programa uno por Revisión futura en su
 * `scheduled_for` y cancela los de Decisiones no elegibles. Nunca toca ids sin prefijo `review-`.
 * Devuelve el permiso resultante, o `null` si algo falló (nunca lanza ni registra contenido: en
 * desarrollo, solo un código).
 */
export function syncReviewReminders(
  db: SqlDatabase,
  clock: Clock,
  scheduler: NotificationScheduler = getNotificationScheduler(),
): Promise<NotificationPermission | null> {
  const run = queue.then(() => runSync(db, clock, scheduler));
  const result = run.catch(() => {
    if (__DEV__) {
      console.warn('[review] reminder_sync_failed');
    }
    return null;
  });
  queue = result;
  return result;
}
