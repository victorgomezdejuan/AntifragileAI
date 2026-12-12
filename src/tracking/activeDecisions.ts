import {
  createAssumptionRepository,
  createDecisionRepository,
  createDilemmaRepository,
  createOptionRepository,
  type DecisionStatus,
  type ReversibilityClass,
  type SqlDatabase,
} from '@/db';
import type { Clock } from '@/lib/clock';

import { isCheckinDue } from './checkinSchedule';
import { isReminderEligible, loadCheckinAnchor } from './reminders';
import { deriveValidity, VALIDITY_VALUES, type Validity } from './validity';

/** Estados "en curso" que lista la pestaña Activas (D1): Pendiente de revisión no desaparece antes de revisarse. */
export const ACTIVE_DECISION_STATUSES = ['active', 'pending_review'] as const satisfies readonly DecisionStatus[];

/**
 * Resumen cerrado de una Decisión para Activas (D3, escudo anti-retrospectiva): solo la Opción
 * elegida, el texto del Dilema, la clase sellada, la Validez derivada, si tiene Barbell (booleano)
 * y si tiene el Check-in pendiente (booleano, `checkin-reminders` D9). Nunca Criterio, Confianza,
 * Supuestos, L_max, Pre-mortem, Contención, partes del Barbell, Hechos/Evaluación sellados ni fechas.
 */
export interface ActiveDecisionSummary {
  id: number;
  dilemmaText: string;
  chosenOption: { description: string; isStatusQuo: boolean };
  reversibilityClass: ReversibilityClass;
  validity: Validity;
  hasBarbell: boolean;
  /** `active` sin Resultado Real y con 14 días o más desde el último Check-in (o el compromiso). */
  checkinDue: boolean;
}

// Solo lectura: los repositorios piden un Clock pero las lecturas no lo usan.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

/**
 * Decisiones en curso (`active`/`pending_review`), de la más reciente a la más antigua. `clock` fija
 * el "ahora" del Check-in pendiente (`pending_review` nunca lo está: D3 de `checkin-reminders`).
 */
export async function listActiveDecisions(db: SqlDatabase, clock: Clock): Promise<ActiveDecisionSummary[]> {
  const now = clock.now().getTime();
  const decisions = createDecisionRepository(db, READ_ONLY_CLOCK);
  const options = createOptionRepository(db, READ_ONLY_CLOCK);
  const assumptions = createAssumptionRepository(db, READ_ONLY_CLOCK);
  const dilemmas = createDilemmaRepository(db, READ_ONLY_CLOCK);

  const records = await decisions.listByStatus(ACTIVE_DECISION_STATUSES);
  const summaries: ActiveDecisionSummary[] = [];
  for (const decision of records) {
    const option = await options.getById(decision.chosenOptionId);
    const states = (await assumptions.listByDecision(decision.id)).map(({ weight, state }) => ({ weight, state }));
    summaries.push({
      id: decision.id,
      dilemmaText: (await dilemmas.getById(decision.dilemmaId))?.text ?? '',
      chosenOption: { description: option?.description ?? '', isStatusQuo: option?.isStatusQuo ?? false },
      reversibilityClass: decision.reversibilityClass,
      validity: deriveValidity(states),
      hasBarbell: decision.barbellSafe !== null,
      checkinDue: (await isReminderEligible(db, decision)) && isCheckinDue(await loadCheckinAnchor(db, decision), now),
    });
  }
  return summaries;
}

/** Recuento por Validez (enteros) para la fila de filtros. */
type WithValidity = { validity: Validity };

export function countByValidity(items: readonly WithValidity[]): Record<Validity, number> {
  const counts = Object.fromEntries(VALIDITY_VALUES.map((v) => [v, 0])) as Record<Validity, number>;
  for (const item of items) counts[item.validity] += 1;
  return counts;
}
