/**
 * Reevaluación de una Decisión Stale (`stale-reevaluation`, sin React). Cuando una Decisión en curso
 * sin Resultado Real tiene algún Supuesto Clave Roto (Validez derivada Stale), el usuario responde a
 * la Alerta de Reevaluación: **mantener** (justificación obligatoria, pasa el gate de crisis),
 * **revertir** (Decisión → `reverted`) o **reabrir** (Dilema `draft` vinculado con
 * `replaces_decision_id`). Cada respuesta se escribe en **una** transacción con la guarda de
 * elegibilidad (D2) en el `WHERE` del propio `INSERT` del registro append-only `reevaluation`.
 * Nunca registra contenido del usuario: los errores llevan código e id.
 */
import {
  createAssumptionRepository,
  createBlindReviewRepository,
  createDecisionRepository,
  createDilemmaRepository,
  createOptionRepository,
  createReevaluationRepository,
  withTransaction,
  type DecisionRecord,
  type DilemmaStatus,
  type ReversibilityClass,
  type SqlDatabase,
} from '@/db';
import type { Clock } from '@/lib/clock';
import { CrisisSignalError, hasCrisisSignal } from '@/safety';

import { ACTIVE_DECISION_STATUSES } from './activeDecisions';
import { ReevaluationError } from './errors';

/** Límites de la justificación de mantener (D5), longitud tras `trim`. */
export const REEVALUATION_LIMITS = {
  justificationMax: 500,
} as const;

/** Última respuesta no terminal registrada (revertir saca la Decisión de la Reevaluación). */
export type ReevaluationLastAction = 'maintain' | 'reopen';

/**
 * Vista cerrada de la Reevaluación (D8, escudo anti-retrospectiva): lo de la cabecera del Check-in,
 * el texto de los Supuestos Clave Rotos (la causa de la Alerta), la última respuesta y el Dilema
 * vinculado no descartado. Nunca Criterio, Confianza, L_max, Pre-mortem, Contención, Barbell,
 * Hechos o Evaluación sellados, Supuestos no rotos, la justificación guardada ni fechas.
 */
export interface ReevaluationView {
  decisionId: number;
  dilemmaText: string;
  chosenOption: { description: string; isStatusQuo: boolean };
  reversibilityClass: ReversibilityClass;
  brokenKeyAssumptions: { id: number; text: string }[];
  lastAction: ReevaluationLastAction | null;
  linkedDilemma: { id: number; status: DilemmaStatus } | null;
}

export type ReevaluationLoadResult =
  | { status: 'ready'; view: ReevaluationView }
  | { status: 'unavailable' }
  | { status: 'not_found' };

// Las lecturas no usan el reloj; los repositorios lo piden en su constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

const isInProgressStatus = (decision: DecisionRecord): boolean =>
  (ACTIVE_DECISION_STATUSES as readonly string[]).includes(decision.status);

/**
 * D2: en curso (`active`/`pending_review`), sin Resultado Real y con algún Supuesto Clave Roto
 * (equivale a `deriveValidity === 'stale'`; la Validez nunca se guarda).
 */
export async function admitsReevaluation(db: SqlDatabase, decision: DecisionRecord): Promise<boolean> {
  if (!isInProgressStatus(decision)) return false;
  const review = await createBlindReviewRepository(db, READ_ONLY_CLOCK).getByDecision(decision.id);
  if (review && review.recordedAt !== null) return false;
  const assumptions = await createAssumptionRepository(db, READ_ONLY_CLOCK).listByDecision(decision.id);
  return assumptions.some((a) => a.weight === 'key' && a.state === 'broken');
}

/** Carga la Reevaluación: `not_found`, `unavailable` (D2, sin datos) o la vista cerrada. */
export async function loadReevaluation(db: SqlDatabase, decisionId: number): Promise<ReevaluationLoadResult> {
  const decision = await createDecisionRepository(db, READ_ONLY_CLOCK).getById(decisionId);
  if (!decision) return { status: 'not_found' };
  if (!(await admitsReevaluation(db, decision))) return { status: 'unavailable' };

  const option = await createOptionRepository(db, READ_ONLY_CLOCK).getById(decision.chosenOptionId);
  const dilemmas = createDilemmaRepository(db, READ_ONLY_CLOCK);
  const dilemma = await dilemmas.getById(decision.dilemmaId);
  const assumptions = await createAssumptionRepository(db, READ_ONLY_CLOCK).listByDecision(decision.id);
  const linked = await dilemmas.getActiveReplacement(decision.id);
  return {
    status: 'ready',
    view: {
      decisionId: decision.id,
      dilemmaText: dilemma?.text ?? '',
      chosenOption: { description: option?.description ?? '', isStatusQuo: option?.isStatusQuo ?? false },
      reversibilityClass: decision.reversibilityClass,
      brokenKeyAssumptions: assumptions
        .filter((a) => a.weight === 'key' && a.state === 'broken')
        .map(({ id, text }) => ({ id, text })),
      lastAction: await createReevaluationRepository(db, READ_ONLY_CLOCK).lastAction(decision.id),
      linkedDilemma: linked ? { id: linked.id, status: linked.status } : null,
    },
  };
}

/** D5: la justificación pasa el gate de crisis local (sin red, solo booleano). */
export function justificationHasCrisisSignal(justification: string): boolean {
  return hasCrisisSignal([justification]);
}

/** D5: 1–500 caracteres tras `trim`. */
export function isValidJustification(justification: string): boolean {
  const length = justification.trim().length;
  if (length === 0) return false;
  return length <= REEVALUATION_LIMITS.justificationMax;
}

const assertId = (decisionId: number): void => {
  if (!Number.isSafeInteger(decisionId)) throw new ReevaluationError('not_found', decisionId);
};

/**
 * Mantiene la Decisión (D5/D6): gate de crisis **antes** de validar y de abrir la transacción
 * (`CrisisSignalError('local')`, nada se escribe), validación (`invalid_justification`) y, en una
 * transacción, Decisión existente (`not_found`) y fila `maintain` con la justificación recortada
 * (`not_eligible` si la guarda del `INSERT` no escribe). La Decisión sigue en curso y Stale.
 */
export async function maintainDecision(
  db: SqlDatabase,
  clock: Clock,
  decisionId: number,
  justification: string,
): Promise<void> {
  assertId(decisionId);
  if (typeof justification !== 'string') throw new ReevaluationError('invalid_justification', decisionId);
  if (justificationHasCrisisSignal(justification)) throw new CrisisSignalError('local');
  if (!isValidJustification(justification)) throw new ReevaluationError('invalid_justification', decisionId);

  const decisions = createDecisionRepository(db, clock);
  const reevaluations = createReevaluationRepository(db, clock);
  await withTransaction(db, async () => {
    if (!(await decisions.getById(decisionId))) throw new ReevaluationError('not_found', decisionId);
    const written = await reevaluations.insert({
      decisionId,
      action: 'maintain',
      justification: justification.trim(),
      dilemmaId: null,
      createdAt: clock.now().getTime(),
    });
    if (!written) throw new ReevaluationError('not_eligible', decisionId);
  });
}

/**
 * Revierte la Decisión (D6/D7): en una transacción, Decisión existente (`not_found`), fila `revert`
 * guardada (`not_eligible`) y `markReverted` guardado (`state_conflict` si no escribe: ROLLBACK).
 * No toca la Revisión a Ciegas ni el Dilema original. El llamante sincroniza después los
 * recordatorios de Check-in (`syncCheckinReminders` cancela `checkin-<id>`).
 */
export async function revertDecision(db: SqlDatabase, clock: Clock, decisionId: number): Promise<void> {
  assertId(decisionId);
  const decisions = createDecisionRepository(db, clock);
  const reevaluations = createReevaluationRepository(db, clock);
  await withTransaction(db, async () => {
    if (!(await decisions.getById(decisionId))) throw new ReevaluationError('not_found', decisionId);
    const written = await reevaluations.insert({
      decisionId,
      action: 'revert',
      justification: null,
      dilemmaId: null,
      createdAt: clock.now().getTime(),
    });
    if (!written) throw new ReevaluationError('not_eligible', decisionId);
    if (!(await decisions.markReverted(decisionId))) throw new ReevaluationError('state_conflict', decisionId);
  });
}

/**
 * Reabre la Decisión como un Dilema nuevo (D4/D6): en una transacción, Decisión existente
 * (`not_found`) y elegible (`not_eligible`), sin Dilema vinculado no descartado
 * (`already_reopened`); crea un Dilema `draft` con `replaces_decision_id`, el texto, arquetipo e
 * idioma del original y copia sus Opciones (descripción, posición, statu quo y `hidden`), sin
 * Hechos; e inserta la fila `reopen` con su `dilemma_id` (guarda en el `WHERE`; `not_eligible` y
 * ROLLBACK del Dilema si no escribe). La Decisión original sigue en curso hasta su Revisión.
 */
export async function reopenDecision(
  db: SqlDatabase,
  clock: Clock,
  decisionId: number,
): Promise<{ dilemmaId: number }> {
  assertId(decisionId);
  const decisions = createDecisionRepository(db, clock);
  const dilemmas = createDilemmaRepository(db, clock);
  const options = createOptionRepository(db, clock);
  const reevaluations = createReevaluationRepository(db, clock);
  return withTransaction(db, async () => {
    const decision = await decisions.getById(decisionId);
    if (!decision) throw new ReevaluationError('not_found', decisionId);
    if (!(await admitsReevaluation(db, decision))) throw new ReevaluationError('not_eligible', decisionId);
    if (await dilemmas.getActiveReplacement(decisionId)) throw new ReevaluationError('already_reopened', decisionId);

    const original = await dilemmas.getById(decision.dilemmaId);
    if (!original) throw new ReevaluationError('not_found', decisionId);
    const created = await dilemmas.create({
      text: original.text,
      archetype: original.archetype,
      language: original.language,
      status: 'draft',
      replacesDecisionId: decisionId,
    });
    for (const option of await options.listByDilemma(original.id)) {
      await options.create({
        dilemmaId: created.id,
        position: option.position,
        description: option.description,
        isStatusQuo: option.isStatusQuo,
        hidden: option.hidden,
      });
    }
    const written = await reevaluations.insert({
      decisionId,
      action: 'reopen',
      justification: null,
      dilemmaId: created.id,
      createdAt: clock.now().getTime(),
    });
    if (!written) throw new ReevaluationError('not_eligible', decisionId);
    return { dilemmaId: created.id };
  });
}
