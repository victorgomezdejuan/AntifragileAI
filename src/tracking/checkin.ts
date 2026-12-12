/**
 * Check-in de Supuestos (`assumption-checkin`, sin React). El usuario marca cada Supuesto de una
 * Decisión en curso como Intacto, Debilitado o Roto; la Validez se deriva siempre con
 * `deriveValidity` (nunca se guarda). `loadCheckin` devuelve un DTO cerrado (D3, escudo
 * anti-retrospectiva) y `saveCheckin` escribe en **una** transacción el nuevo estado de cada
 * Supuesto cambiado y su fila de historial (`source = 'checkin'`), más la fila del registro de
 * Check-ins (`checkin`, `checkin-reminders` D1); `recordUnchangedCheckin` registra un Check-in "Todo
 * sigue igual". Sin texto libre (D6): no aplica el gate de crisis. Nunca registra contenido del usuario.
 */
import {
  createAssumptionRepository,
  createBlindReviewRepository,
  createCheckinRepository,
  createDecisionRepository,
  createDilemmaRepository,
  createOptionRepository,
  withTransaction,
  type AssumptionState,
  type AssumptionWeight,
  type DecisionRecord,
  type ReversibilityClass,
  type SqlDatabase,
} from '@/db';
import type { Clock } from '@/lib/clock';

import { ACTIVE_DECISION_STATUSES } from './activeDecisions';
import { CheckinError } from './errors';

/** Estados de un Supuesto, en el orden del selector. */
export const ASSUMPTION_STATES = ['intact', 'weakened', 'broken'] as const satisfies readonly AssumptionState[];

/**
 * Transiciones permitidas (D1, `docs/domain-model.md`: `Intacto ⇄ Debilitado → Roto`):
 * intact → weakened, weakened → intact, intact → broken, weakened → broken. Roto es terminal.
 * Mismo estado = sin cambio (`false`: no es una transición). Pura.
 */
export function isAllowedTransition(from: AssumptionState, to: AssumptionState): boolean {
  if (from === to || from === 'broken') return false;
  return ASSUMPTION_STATES.includes(to);
}

/** Supuesto en el Check-in: solo lo necesario para marcar su estado (D3). */
export interface CheckinAssumption {
  id: number;
  position: number;
  text: string;
  weight: AssumptionWeight;
  state: AssumptionState;
}

/**
 * Vista cerrada del Check-in (D3): lo de Activas (sin Validez ni Barbell) más texto, peso y estado
 * de los Supuestos. Nunca Criterio, Confianza, L_max, Pre-mortem, Contención, Barbell, Hechos o
 * Evaluación sellados ni fechas.
 */
export interface CheckinView {
  decisionId: number;
  dilemmaText: string;
  chosenOption: { description: string; isStatusQuo: boolean };
  reversibilityClass: ReversibilityClass;
  assumptions: CheckinAssumption[];
}

export type CheckinLoadResult =
  | { status: 'ready'; view: CheckinView }
  | { status: 'unavailable' }
  | { status: 'not_found' };

/** Cambio pedido por la UI: solo id y estado nuevo (nunca Validez). */
export interface CheckinChange {
  assumptionId: number;
  state: AssumptionState;
}

// Las lecturas no usan el reloj; los repositorios lo piden en su constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

const isInProgressStatus = (decision: DecisionRecord): boolean =>
  (ACTIVE_DECISION_STATUSES as readonly string[]).includes(decision.status);

/** D2: en curso y sin Resultado Real registrado. */
async function admitsCheckin(db: SqlDatabase, decision: DecisionRecord): Promise<boolean> {
  if (!isInProgressStatus(decision)) return false;
  const review = await createBlindReviewRepository(db, READ_ONLY_CLOCK).getByDecision(decision.id);
  return !review || review.recordedAt === null;
}

/** Carga el Check-in de una Decisión: `not_found`, `unavailable` (D2, sin datos) o la vista cerrada. */
export async function loadCheckin(db: SqlDatabase, decisionId: number): Promise<CheckinLoadResult> {
  const decision = await createDecisionRepository(db, READ_ONLY_CLOCK).getById(decisionId);
  if (!decision) return { status: 'not_found' };
  if (!(await admitsCheckin(db, decision))) return { status: 'unavailable' };

  const option = await createOptionRepository(db, READ_ONLY_CLOCK).getById(decision.chosenOptionId);
  const dilemma = await createDilemmaRepository(db, READ_ONLY_CLOCK).getById(decision.dilemmaId);
  const records = await createAssumptionRepository(db, READ_ONLY_CLOCK).listByDecision(decision.id);
  return {
    status: 'ready',
    view: {
      decisionId: decision.id,
      dilemmaText: dilemma?.text ?? '',
      chosenOption: { description: option?.description ?? '', isStatusQuo: option?.isStatusQuo ?? false },
      reversibilityClass: decision.reversibilityClass,
      assumptions: records.map(({ id, position, text, weight, state }) => ({ id, position, text, weight, state })),
    },
  };
}

const isState = (value: unknown): value is AssumptionState =>
  typeof value === 'string' && (ASSUMPTION_STATES as readonly string[]).includes(value);

/**
 * Guarda un Check-in (D4). Valida fuera de la transacción (lista no vacía, ids únicos, estados
 * conocidos) y, en **una** transacción: Decisión existente (`not_found`) y en curso sin Resultado
 * Real (`not_in_progress`), Supuestos de esa Decisión (`invalid_input`), descarta cambios a mismo
 * estado (`empty` si no queda ninguno), transiciones permitidas (`invalid_transition`) y, por cada
 * cambio, `changeState` guardado (`state_conflict` si no escribe: ROLLBACK de todo), y la fila del
 * registro `checkin` con el número de cambios (`state_conflict` si no escribe). Todo lleva el mismo
 * `changedAt` (`clock`). Devuelve cuántos Supuestos cambiaron.
 */
export async function saveCheckin(
  db: SqlDatabase,
  clock: Clock,
  decisionId: number,
  changes: readonly CheckinChange[],
): Promise<{ changed: number }> {
  if (!Array.isArray(changes) || changes.length === 0) throw new CheckinError('empty', decisionId);
  const ids = new Set<number>();
  for (const change of changes) {
    if (!Number.isSafeInteger(change?.assumptionId) || !isState(change?.state) || ids.has(change.assumptionId)) {
      throw new CheckinError('invalid_input', decisionId);
    }
    ids.add(change.assumptionId);
  }

  const decisions = createDecisionRepository(db, clock);
  const assumptions = createAssumptionRepository(db, clock);
  const checkins = createCheckinRepository(db, clock);
  return withTransaction(db, async () => {
    const decision = await decisions.getById(decisionId);
    if (!decision) throw new CheckinError('not_found', decisionId);
    if (!(await admitsCheckin(db, decision))) throw new CheckinError('not_in_progress', decisionId);

    const current = new Map((await assumptions.listByDecision(decisionId)).map((a) => [a.id, a.state]));
    const pending: { assumptionId: number; from: AssumptionState; to: AssumptionState }[] = [];
    for (const change of changes) {
      const from = current.get(change.assumptionId);
      if (from === undefined) throw new CheckinError('invalid_input', decisionId);
      if (from === change.state) continue;
      if (!isAllowedTransition(from, change.state)) throw new CheckinError('invalid_transition', decisionId);
      pending.push({ assumptionId: change.assumptionId, from, to: change.state });
    }
    if (pending.length === 0) throw new CheckinError('empty', decisionId);

    const changedAt = clock.now().getTime();
    for (const { assumptionId, from, to } of pending) {
      const written = await assumptions.changeState({ assumptionId, decisionId, from, to, source: 'checkin', changedAt });
      if (!written) throw new CheckinError('state_conflict', decisionId);
    }
    const recorded = await checkins.insert({ decisionId, completedAt: changedAt, changedCount: pending.length });
    if (!recorded) throw new CheckinError('state_conflict', decisionId);
    return { changed: pending.length };
  });
}

/**
 * Registra un Check-in sin cambios ("Todo sigue igual", `checkin-reminders` D8): en una transacción,
 * Decisión existente (`not_found`) y en curso sin Resultado Real (`not_in_progress`) e inserta la
 * fila `checkin` con `changedCount = 0` (`state_conflict` si la guarda del `INSERT` no escribe).
 * No toca ningún Supuesto. Devuelve el instante registrado.
 */
export async function recordUnchangedCheckin(
  db: SqlDatabase,
  clock: Clock,
  decisionId: number,
): Promise<{ completedAt: number }> {
  if (!Number.isSafeInteger(decisionId)) throw new CheckinError('not_found', decisionId);
  const decisions = createDecisionRepository(db, clock);
  const checkins = createCheckinRepository(db, clock);
  return withTransaction(db, async () => {
    const decision = await decisions.getById(decisionId);
    if (!decision) throw new CheckinError('not_found', decisionId);
    if (!(await admitsCheckin(db, decision))) throw new CheckinError('not_in_progress', decisionId);
    const completedAt = clock.now().getTime();
    const recorded = await checkins.insert({ decisionId, completedAt, changedCount: 0 });
    if (!recorded) throw new CheckinError('state_conflict', decisionId);
    return { completedAt };
  });
}
