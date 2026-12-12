/**
 * Recordatorios locales de Check-in (`checkin-reminders`, D3/D4/D6/D7; sin React). Cada Decisión
 * `active` sin Resultado Real tiene una notificación `checkin-<id>` en el próximo múltiplo de 14 días
 * desde su ancla (último Check-in o compromiso). Toda programación pasa por `src/notifications`; el
 * texto es plantilla i18n (nunca contenido del usuario) y `data` solo lleva `kind` y el id numérico.
 */
import {
  createBlindReviewRepository,
  createCheckinRepository,
  createDecisionRepository,
  type DecisionRecord,
  type SqlDatabase,
} from '@/db';
import { i18n } from '@/i18n';
import type { Clock } from '@/lib/clock';
import {
  getNotificationScheduler,
  type NotificationPermission,
  type NotificationScheduler,
  type ScheduleRequest,
} from '@/notifications';

import { CHECKIN_INTERVAL_DAYS, checkinAnchor, nextCheckinReminderAt } from './checkinSchedule';

/** Prefijo de los ids de recordatorio de Check-in; la sincronización nunca toca otros ids. */
export const CHECKIN_REMINDER_PREFIX = 'checkin-';
/** Canal de Android de los recordatorios de Check-in. */
export const CHECKIN_CHANNEL_ID = 'checkin';

export const checkinReminderId = (decisionId: number): string => `${CHECKIN_REMINDER_PREFIX}${decisionId}`;

// Las lecturas no usan el reloj; los repositorios lo piden en su constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

/**
 * D3: solo Decisiones `active` sin Resultado Real registrado reciben recordatorio y marca de
 * pendiente. D7 de `blind-review-record`: tampoco si su Revisión a Ciegas ya venció
 * (`now >= scheduledFor`): ya es "Pendiente de revisión" aunque su `status` siga `active`.
 */
export async function isReminderEligible(db: SqlDatabase, decision: DecisionRecord, now: number): Promise<boolean> {
  if (decision.status !== 'active') return false;
  const review = await createBlindReviewRepository(db, READ_ONLY_CLOCK).getByDecision(decision.id);
  if (!review) return true;
  return review.recordedAt === null && now < review.scheduledFor;
}

/** D2: ancla del calendario de la Decisión (último Check-in o compromiso). */
export async function loadCheckinAnchor(db: SqlDatabase, decision: DecisionRecord): Promise<number> {
  const last = await createCheckinRepository(db, READ_ONLY_CLOCK).lastCompletedAt(decision.id);
  return checkinAnchor(decision.committedAt, last);
}

/** Petición de notificación de una Decisión (D4): plantilla i18n del idioma activo, sin contenido. */
export function buildCheckinReminder(decisionId: number, fireAt: number): ScheduleRequest {
  return {
    id: checkinReminderId(decisionId),
    fireAt,
    title: i18n.t('reminders.checkin.title'),
    body: i18n.t('reminders.checkin.body', { days: CHECKIN_INTERVAL_DAYS }),
    data: { kind: 'checkin', decisionId },
    channel: { id: CHECKIN_CHANNEL_ID, name: i18n.t('reminders.channel.checkin') },
  };
}

/**
 * D7: acepta solo `{ kind: 'checkin', decisionId }` con `decisionId` entero seguro > 0 y devuelve el
 * id; cualquier otra cosa (otro `kind`, texto, decimales, negativos) → `null` (no se navega).
 */
export function parseCheckinReminderData(data: unknown): number | null {
  if (typeof data !== 'object' || data === null) return null;
  const { kind, decisionId } = data as { kind?: unknown; decisionId?: unknown };
  if (kind !== 'checkin') return null;
  if (typeof decisionId !== 'number' || !Number.isSafeInteger(decisionId) || decisionId <= 0) return null;
  return decisionId;
}

const isCheckinReminderId = (id: string): boolean => id.startsWith(CHECKIN_REMINDER_PREFIX);

// Firma en varias líneas: la guarda de literales de UI es por línea y confunde `>(...)<` con JSX.
async function cancelCheckinReminders(
  scheduler: NotificationScheduler,
  keep: ReadonlySet<string>,
): Promise<void> {
  for (const id of await scheduler.listScheduledIds()) {
    if (isCheckinReminderId(id) && !keep.has(id)) await scheduler.cancel(id);
  }
}

async function runSync(db: SqlDatabase, clock: Clock, scheduler: NotificationScheduler): Promise<NotificationPermission> {
  const now = clock.now().getTime();
  const decisions = await createDecisionRepository(db, READ_ONLY_CLOCK).listByStatus(['active']);
  const eligible: DecisionRecord[] = [];
  for (const decision of decisions) {
    if (await isReminderEligible(db, decision, now)) eligible.push(decision);
  }

  if (eligible.length === 0) {
    // Sin Decisiones elegibles nunca se pide el permiso.
    await cancelCheckinReminders(scheduler, new Set());
    return scheduler.getPermission();
  }

  let permission = await scheduler.getPermission();
  if (permission === 'undetermined') permission = await scheduler.requestPermission();
  if (permission !== 'granted') {
    await cancelCheckinReminders(scheduler, new Set());
    return permission;
  }

  const keep = new Set<string>();
  for (const decision of eligible) {
    const anchor = await loadCheckinAnchor(db, decision);
    const request = buildCheckinReminder(decision.id, nextCheckinReminderAt(anchor, now));
    await scheduler.scheduleAt(request);
    keep.add(request.id);
  }
  await cancelCheckinReminders(scheduler, keep);
  return permission;
}

// Cola en módulo: dos sincronizaciones nunca se intercalan (p. ej. arranque y foco de Activas).
let queue: Promise<unknown> = Promise.resolve();

/**
 * Sincroniza los recordatorios de Check-in (D6), idempotente y serializada: sin elegibles cancela
 * los `checkin-*` (sin pedir permiso); con permiso `undetermined` lo pide; sin `granted` cancela los
 * `checkin-*`; con `granted` programa uno por elegible y cancela los sobrantes. Nunca toca ids sin
 * prefijo `checkin-`. Devuelve el permiso resultante, o `null` si algo falló (nunca lanza ni
 * registra contenido: en desarrollo, solo un código).
 */
export function syncCheckinReminders(
  db: SqlDatabase,
  clock: Clock,
  scheduler: NotificationScheduler = getNotificationScheduler(),
): Promise<NotificationPermission | null> {
  const run = queue.then(() => runSync(db, clock, scheduler));
  const result = run.catch(() => {
    if (__DEV__) {
      console.warn('[reminders] checkin_sync_failed');
    }
    return null;
  });
  queue = result;
  return result;
}
