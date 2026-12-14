/**
 * Revisión a Ciegas: registro del Resultado Real (`blind-review-record`, sin React). La
 * disponibilidad se deriva de `scheduled_for` y del Reloj (D3); el registro es único e
 * irreversible y se escribe en **una** transacción con las guardas en el `WHERE` (D6). Los DTOs son
 * cerrados (D8, escudo anti-retrospectiva): nunca Confianza Inicial, Supuestos, L_max, Pre-mortem,
 * Contención, Barbell, Hechos o Evaluación sellados. Única excepción: el Criterio de Éxito en
 * `BlindReviewView` (D1). Nunca registra contenido del usuario: los errores llevan código e id.
 */
import {
  createBlindReviewRepository,
  createDecisionRepository,
  createDilemmaRepository,
  createOptionRepository,
  withTransaction,
  type DecisionRecord,
  type DecisionStatus,
  type Fulfillment,
  type ReversibilityClass,
  type SqlDatabase,
} from '@/db';
import type { Clock } from '@/lib/clock';
import { CrisisSignalError, hasCrisisSignal } from '@/safety';

import { BlindReviewError, type BlindReviewErrorCode } from './errors';
import { dayNumber, daysUntilAvailable, isReviewAvailable } from './schedule';

/** Límites del registro (D6), longitudes tras `trim`. */
export const BLIND_REVIEW_LIMITS = {
  outcomeMax: 1000,
  shockMax: 160,
  shocksMax: 3,
} as const;

/** Cumplimiento del Criterio de Éxito, en el orden de la UI (sin valores numéricos). */
export const FULFILLMENT_VALUES = ['met', 'partial', 'not_met'] as const satisfies readonly Fulfillment[];

/** Estados cuya Revisión sin registrar se puede registrar (D3): también Revertidas. */
export const REVIEWABLE_STATUSES = ['active', 'pending_review', 'reverted'] as const satisfies readonly DecisionStatus[];

/** Estados de una Revisión registrada (pendiente de revelar o revelada) que lista la pestaña (D9). */
export const RECORDED_STATUSES = ['reviewed', 'reverted'] as const satisfies readonly DecisionStatus[];

/** `revealed` (`blind-review-reveal`, D8): Revisión registrada y ya revelada. */
export type BlindReviewAvailability = 'available' | 'scheduled' | 'recorded' | 'revealed';

/**
 * Resumen cerrado para la lista de Revisión (D8). Solo `scheduled` lleva días (enteros). Nunca
 * Criterio, Confianza, Supuestos, L_max, Pre-mortem, Contención, Barbell (ni `hasBarbell`, D2),
 * Hechos/Evaluación sellados, `engineVersion` ni la justificación de mantener.
 */
export interface BlindReviewSummary {
  decisionId: number;
  dilemmaText: string;
  chosenOption: { description: string; isStatusQuo: boolean };
  reversibilityClass: ReversibilityClass;
  isReverted: boolean;
  availability: BlindReviewAvailability;
  daysUntilAvailable: number | null;
}

/**
 * Vista cerrada del formulario de registro (D8). `successCriterion` es la **única** excepción al
 * escudo (D1 de `blind-review-record`, `CONSTRAINTS.md`): el Cumplimiento se juzga contra él.
 * Para retirarla basta con quitar este campo, su lectura en `loadBlindReview` y su render.
 */
export interface BlindReviewView {
  decisionId: number;
  dilemmaText: string;
  chosenOption: { description: string; isStatusQuo: boolean };
  reversibilityClass: ReversibilityClass;
  isReverted: boolean;
  /** Día desde el compromiso (entero, `floor`). */
  dayNumber: number;
  /** D1: Criterio de Éxito sellado (contenido del usuario). */
  successCriterion: string;
}

export type BlindReviewLoadResult =
  | { status: 'not_found' }
  | { status: 'not_eligible' }
  | { status: 'recorded' }
  | { status: 'revealed' }
  | { status: 'scheduled'; daysUntilAvailable: number }
  | { status: 'ready'; view: BlindReviewView };

/** Lo que envía el formulario (sin normalizar). `fulfillment` sin valor por defecto. */
export interface BlindReviewInput {
  actualOutcome: string;
  fulfillment: Fulfillment | null;
  shocks: readonly string[];
}

export type BlindReviewInputCode = Extract<
  BlindReviewErrorCode,
  'invalid_outcome' | 'invalid_fulfillment' | 'too_many_shocks' | 'shock_too_long'
>;

export type BlindReviewValidation =
  | { ok: true; value: { actualOutcome: string; fulfillment: Fulfillment; shocks: string[] } }
  | { ok: false; code: BlindReviewInputCode };

// Las lecturas no usan el reloj; los repositorios lo piden en su constructor.
export const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

const isReviewable = (status: DecisionStatus): boolean => (REVIEWABLE_STATUSES as readonly string[]).includes(status);

/** Cabecera cerrada común a los DTOs de Revisión (también la usa `reveal.ts`; no se exporta en `index`). */
export async function headerOf(db: SqlDatabase, decision: DecisionRecord) {
  const option = await createOptionRepository(db, READ_ONLY_CLOCK).getById(decision.chosenOptionId);
  const dilemma = await createDilemmaRepository(db, READ_ONLY_CLOCK).getById(decision.dilemmaId);
  return {
    decisionId: decision.id,
    dilemmaText: dilemma?.text ?? '',
    chosenOption: { description: option?.description ?? '', isStatusQuo: option?.isStatusQuo ?? false },
    reversibilityClass: decision.reversibilityClass,
    isReverted: decision.status === 'reverted',
  };
}

/**
 * Lista de la pestaña Revisión (D9): Disponibles (`scheduled_for ASC`), Programadas
 * (`scheduled_for ASC`), Registradas sin revelar (`recorded_at DESC`) y Reveladas (`revealed_at
 * DESC`, `blind-review-reveal` D8), en ese orden. Incluye `active`/`pending_review`/`reverted` sin
 * Resultado Real y `reviewed`/`reverted` registradas; excluye `archived`.
 */
export async function listBlindReviews(db: SqlDatabase, clock: Clock): Promise<BlindReviewSummary[]> {
  const now = clock.now().getTime();
  const reviews = createBlindReviewRepository(db, READ_ONLY_CLOCK);
  const decisions = await createDecisionRepository(db, READ_ONLY_CLOCK).listByStatus([
    ...REVIEWABLE_STATUSES,
    'reviewed',
  ]);

  const available: { at: number; item: BlindReviewSummary }[] = [];
  const scheduled: { at: number; item: BlindReviewSummary }[] = [];
  const recorded: { at: number; item: BlindReviewSummary }[] = [];
  const revealed: { at: number; item: BlindReviewSummary }[] = [];
  for (const decision of decisions) {
    const review = await reviews.getByDecision(decision.id);
    if (!review) continue;
    if (review.recordedAt === null) {
      if (!isReviewable(decision.status)) continue;
      const header = await headerOf(db, decision);
      if (isReviewAvailable(review.scheduledFor, review.recordedAt, now)) {
        available.push({ at: review.scheduledFor, item: { ...header, availability: 'available', daysUntilAvailable: null } });
      } else {
        scheduled.push({
          at: review.scheduledFor,
          item: { ...header, availability: 'scheduled', daysUntilAvailable: daysUntilAvailable(review.scheduledFor, now) },
        });
      }
    } else if ((RECORDED_STATUSES as readonly string[]).includes(decision.status)) {
      const header = await headerOf(db, decision);
      if (review.revealedAt === null) {
        recorded.push({ at: review.recordedAt, item: { ...header, availability: 'recorded', daysUntilAvailable: null } });
      } else {
        revealed.push({ at: review.revealedAt, item: { ...header, availability: 'revealed', daysUntilAvailable: null } });
      }
    }
  }
  available.sort((a, b) => a.at - b.at || a.item.decisionId - b.item.decisionId);
  scheduled.sort((a, b) => a.at - b.at || a.item.decisionId - b.item.decisionId);
  recorded.sort((a, b) => b.at - a.at || b.item.decisionId - a.item.decisionId);
  revealed.sort((a, b) => b.at - a.at || b.item.decisionId - a.item.decisionId);
  return [...available, ...scheduled, ...recorded, ...revealed].map(({ item }) => item);
}

/**
 * Carga el formulario (D8): `not_found`, `recorded` (ya registrado, sin revelar), `revealed` (ya
 * revelado: la pantalla carga la comparación con `loadRevealedReview`), `not_eligible` (estado sin
 * Revisión registrable o sin Revisión), `scheduled` con los días que faltan o `ready` con la vista.
 * Los estados no `ready` no llevan contenido.
 */
export async function loadBlindReview(db: SqlDatabase, clock: Clock, decisionId: number): Promise<BlindReviewLoadResult> {
  if (!Number.isSafeInteger(decisionId)) return { status: 'not_found' };
  const decision = await createDecisionRepository(db, READ_ONLY_CLOCK).getById(decisionId);
  if (!decision) return { status: 'not_found' };
  const review = await createBlindReviewRepository(db, READ_ONLY_CLOCK).getByDecision(decisionId);
  if (!review) return { status: 'not_eligible' };
  if (review.recordedAt !== null) return { status: review.revealedAt === null ? 'recorded' : 'revealed' };
  if (!isReviewable(decision.status)) return { status: 'not_eligible' };
  const now = clock.now().getTime();
  if (!isReviewAvailable(review.scheduledFor, review.recordedAt, now)) {
    return { status: 'scheduled', daysUntilAvailable: daysUntilAvailable(review.scheduledFor, now) };
  }
  return {
    status: 'ready',
    view: {
      ...(await headerOf(db, decision)),
      dayNumber: dayNumber(decision.committedAt, now),
      // D1 (excepción explícita del escudo): retirar aquí si se rechaza en la PR.
      successCriterion: decision.successCriterion,
    },
  };
}

/**
 * D4: pasa a `pending_review` las Decisiones `active` con la Revisión vencida y sin registrar (un
 * único `UPDATE` guardado). Nunca toca `reverted`. Nunca lanza ni registra contenido: devuelve el
 * número de filas cambiadas o `null` si falló (en desarrollo, solo un código).
 */
export async function promoteDueReviews(db: SqlDatabase, clock: Clock): Promise<number | null> {
  try {
    const now = clock.now().getTime();
    return await createDecisionRepository(db, clock).markPendingReviewDue(now);
  } catch {
    if (__DEV__) {
      console.warn('[review] promote_due_failed');
    }
    return null;
  }
}

/** Gate de crisis (D6): Resultado Real y shocks, local y sin red; solo booleano. */
export function blindReviewHasCrisisSignal(input: Pick<BlindReviewInput, 'actualOutcome' | 'shocks'>): boolean {
  return hasCrisisSignal([input.actualOutcome, ...input.shocks]);
}

/**
 * Validación pura (D6): Resultado Real 1–1000 tras `trim`; Cumplimiento conocido (sin valor por
 * defecto); shocks recortados, vacíos descartados, como mucho 3 y cada uno ≤ 160.
 */
export function validateBlindReviewInput(input: BlindReviewInput): BlindReviewValidation {
  const actualOutcome = typeof input.actualOutcome === 'string' ? input.actualOutcome.trim() : '';
  if (actualOutcome.length === 0 || actualOutcome.length > BLIND_REVIEW_LIMITS.outcomeMax) {
    return { ok: false, code: 'invalid_outcome' };
  }
  if (!(FULFILLMENT_VALUES as readonly unknown[]).includes(input.fulfillment)) {
    return { ok: false, code: 'invalid_fulfillment' };
  }
  const raw = Array.isArray(input.shocks) ? input.shocks : [];
  const shocks = raw.map((shock) => (typeof shock === 'string' ? shock.trim() : '')).filter((shock) => shock.length > 0);
  if (shocks.length > BLIND_REVIEW_LIMITS.shocksMax) return { ok: false, code: 'too_many_shocks' };
  if (shocks.some((shock) => shock.length > BLIND_REVIEW_LIMITS.shockMax)) return { ok: false, code: 'shock_too_long' };
  return { ok: true, value: { actualOutcome, fulfillment: input.fulfillment as Fulfillment, shocks } };
}

/**
 * Registra el Resultado Real (D6): id válido (`not_found`), gate de crisis **antes** de validar y
 * de abrir la transacción (`CrisisSignalError('local')`, nada se escribe), validación por código y,
 * en **una** transacción: Decisión existente (`not_found`), `blindReviewRepository.record` guardado
 * (si no escribe: `already_recorded` / `not_eligible` / `not_available` / `state_conflict`) y, si
 * estaba en curso, `markReviewed` (`state_conflict` y ROLLBACK si no escribe). Una Revertida sigue
 * `reverted`. El llamante sincroniza después los recordatorios de Check-in.
 */
export async function recordBlindReview(
  db: SqlDatabase,
  clock: Clock,
  decisionId: number,
  input: BlindReviewInput,
): Promise<void> {
  if (!Number.isSafeInteger(decisionId)) throw new BlindReviewError('not_found', decisionId);
  const texts = [
    typeof input.actualOutcome === 'string' ? input.actualOutcome : '',
    ...(Array.isArray(input.shocks) ? input.shocks.filter((s): s is string => typeof s === 'string') : []),
  ];
  if (hasCrisisSignal(texts)) throw new CrisisSignalError('local');
  const validation = validateBlindReviewInput(input);
  if (!validation.ok) throw new BlindReviewError(validation.code, decisionId);
  const { actualOutcome, fulfillment, shocks } = validation.value;

  const decisions = createDecisionRepository(db, clock);
  const reviews = createBlindReviewRepository(db, clock);
  const now = clock.now().getTime();
  await withTransaction(db, async () => {
    const decision = await decisions.getById(decisionId);
    if (!decision) throw new BlindReviewError('not_found', decisionId);
    const written = await reviews.record(
      decisionId,
      { recordedAt: now, actualOutcome, fulfillment, unforeseenShocks: shocks },
      now,
    );
    if (!written) {
      const review = await reviews.getByDecision(decisionId);
      if (!review) throw new BlindReviewError('not_eligible', decisionId);
      if (review.recordedAt !== null) throw new BlindReviewError('already_recorded', decisionId);
      if (!isReviewable(decision.status)) throw new BlindReviewError('not_eligible', decisionId);
      if (now < review.scheduledFor) throw new BlindReviewError('not_available', decisionId);
      throw new BlindReviewError('state_conflict', decisionId);
    }
    if (decision.status === 'active' || decision.status === 'pending_review') {
      if (!(await decisions.markReviewed(decisionId))) throw new BlindReviewError('state_conflict', decisionId);
    }
  });
}
