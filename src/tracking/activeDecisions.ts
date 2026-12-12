import {
  createAssumptionRepository,
  createBlindReviewRepository,
  createDecisionRepository,
  createDilemmaRepository,
  createOptionRepository,
  createReevaluationRepository,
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
 * Estado de la Alerta de Reevaluación en la Tarjeta (`stale-reevaluation`, D8): `none` si no es
 * Stale en curso sin Resultado Real; si lo es, la última respuesta registrada (`maintained`/
 * `reopened`) o `pending` si no hay ninguna.
 */
export type ReevaluationBadge = 'none' | 'pending' | 'maintained' | 'reopened';

/**
 * Resumen cerrado de una Decisión para Activas (D3, escudo anti-retrospectiva): solo la Opción
 * elegida, el texto del Dilema, la clase sellada, la Validez derivada, si tiene Barbell (booleano),
 * si tiene el Check-in pendiente (booleano, `checkin-reminders` D9) y el código de la Alerta de
 * Reevaluación (`stale-reevaluation` D8, sin justificación). Nunca Criterio, Confianza,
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
  /** Alerta de Reevaluación (D8): solo un código, nunca la justificación ni fechas. */
  reevaluation: ReevaluationBadge;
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
  const reviews = createBlindReviewRepository(db, READ_ONLY_CLOCK);
  const reevaluations = createReevaluationRepository(db, READ_ONLY_CLOCK);

  const records = await decisions.listByStatus(ACTIVE_DECISION_STATUSES);
  const summaries: ActiveDecisionSummary[] = [];
  for (const decision of records) {
    const option = await options.getById(decision.chosenOptionId);
    const states = (await assumptions.listByDecision(decision.id)).map(({ weight, state }) => ({ weight, state }));
    const validity = deriveValidity(states);
    let reevaluation: ReevaluationBadge = 'none';
    if (validity === 'stale' && (await reviews.getByDecision(decision.id))?.recordedAt == null) {
      const last = await reevaluations.lastAction(decision.id);
      reevaluation = last === 'maintain' ? 'maintained' : last === 'reopen' ? 'reopened' : 'pending';
    }
    summaries.push({
      id: decision.id,
      dilemmaText: (await dilemmas.getById(decision.dilemmaId))?.text ?? '',
      chosenOption: { description: option?.description ?? '', isStatusQuo: option?.isStatusQuo ?? false },
      reversibilityClass: decision.reversibilityClass,
      validity,
      hasBarbell: decision.barbellSafe !== null,
      checkinDue: (await isReminderEligible(db, decision, now)) && isCheckinDue(await loadCheckinAnchor(db, decision), now),
      reevaluation,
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
