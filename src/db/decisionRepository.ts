import type { Clock } from '@/lib/clock';

import type { DecisionRecord, DecisionStatus, NewDecision, ReversibilityClass } from './records';
import type { SqlDatabase } from './types';

interface DecisionRow {
  id: number;
  dilemma_id: number;
  chosen_option_id: number;
  reversibility_class: ReversibilityClass;
  success_criterion: string;
  initial_confidence: number;
  l_max: string;
  pre_mortem: string | null;
  containment_plan: string | null;
  barbell_safe: string | null;
  barbell_bet: string | null;
  sealed_facts_json: string;
  sealed_evaluation_json: string;
  engine_version: string;
  committed_at: number;
  status: DecisionStatus;
  updated_at: number;
}

const toRecord = (row: DecisionRow): DecisionRecord => ({
  id: row.id,
  dilemmaId: row.dilemma_id,
  chosenOptionId: row.chosen_option_id,
  reversibilityClass: row.reversibility_class,
  successCriterion: row.success_criterion,
  initialConfidence: row.initial_confidence,
  lMax: row.l_max,
  preMortem: row.pre_mortem,
  containmentPlan: row.containment_plan,
  barbellSafe: row.barbell_safe,
  barbellBet: row.barbell_bet,
  sealedFacts: JSON.parse(row.sealed_facts_json),
  sealedEvaluation: JSON.parse(row.sealed_evaluation_json),
  engineVersion: row.engine_version,
  committedAt: row.committed_at,
  status: row.status,
  updatedAt: row.updated_at,
});

/**
 * Decisiones comprometidas. Sin funciones de edición: el Razonamiento Sellado es inmutable
 * (lo garantiza además el trigger `decision_sealed`). Los únicos cambios de `status` son
 * `markReverted` (`stale-reevaluation`), `markPendingReviewDue` y `markReviewed`
 * (`blind-review-record`); solo tocan `status`/`updated_at` (fuera del sellado).
 */
export function createDecisionRepository(db: SqlDatabase, clock: Clock) {
  const getById = async (id: number): Promise<DecisionRecord | null> => {
    const row = await db.getFirst<DecisionRow>('SELECT * FROM decision WHERE id = ?', [id]);
    return row ? toRecord(row) : null;
  };

  return {
    async create(input: NewDecision): Promise<DecisionRecord> {
      const now = clock.now().getTime();
      const { lastInsertRowId } = await db.run(
        `INSERT INTO decision (
           dilemma_id, chosen_option_id, reversibility_class, success_criterion, initial_confidence,
           l_max, pre_mortem, containment_plan, barbell_safe, barbell_bet, sealed_facts_json,
           sealed_evaluation_json, engine_version, committed_at, status, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          input.dilemmaId,
          input.chosenOptionId,
          input.reversibilityClass,
          input.successCriterion,
          input.initialConfidence,
          input.lMax,
          input.preMortem,
          input.containmentPlan,
          input.barbellSafe,
          input.barbellBet,
          JSON.stringify(input.sealedFacts),
          JSON.stringify(input.sealedEvaluation),
          input.engineVersion,
          now,
          input.status ?? 'active',
          now,
        ],
      );
      return (await getById(lastInsertRowId))!;
    },
    getById,
    /** La Decisión de un Dilema (como mucho una). */
    async getByDilemma(dilemmaId: number): Promise<DecisionRecord | null> {
      const row = await db.getFirst<DecisionRow>('SELECT * FROM decision WHERE dilemma_id = ?', [dilemmaId]);
      return row ? toRecord(row) : null;
    },
    /**
     * Decisiones en alguno de los estados dados, de la más reciente a la más antigua
     * (`committed_at DESC, id DESC`). Sin estados devuelve `[]` sin consultar.
     */
    async listByStatus(statuses: readonly DecisionStatus[]): Promise<DecisionRecord[]> {
      if (statuses.length === 0) return [];
      const placeholders = statuses.map(() => '?').join(', ');
      const rows = await db.getAll<DecisionRow>(
        `SELECT * FROM decision WHERE status IN (${placeholders}) ORDER BY committed_at DESC, id DESC`,
        [...statuses],
      );
      return rows.map(toRecord);
    },
    /**
     * Revierte una Decisión (`status = 'reverted'`, `updated_at` del Clock). Solo si está en curso
     * (`active`/`pending_review`) y sin Resultado Real registrado (cláusula `WHERE`): devuelve `false`
     * si no cambió ninguna fila. Solo lo llama `revertDecision` dentro de su transacción (D6).
     */
    async markReverted(id: number): Promise<boolean> {
      const { changes } = await db.run(
        `UPDATE decision SET status = 'reverted', updated_at = ?
         WHERE id = ? AND status IN ('active', 'pending_review')
           AND NOT EXISTS (SELECT 1 FROM blind_review r WHERE r.decision_id = decision.id AND r.recorded_at IS NOT NULL)`,
        [clock.now().getTime(), id],
      );
      return changes > 0;
    },
    /**
     * D4 de `blind-review-record`: pasa a `pending_review` toda Decisión `active` cuya Revisión a
     * Ciegas sigue sin registrar y ya venció (`scheduled_for <= now`), con `updated_at = now`. Nunca
     * toca `reverted` ni otros estados. Devuelve el número de filas cambiadas. Solo lo llama
     * `promoteDueReviews`; el estado es informativo (la disponibilidad se deriva de `scheduled_for`).
     */
    async markPendingReviewDue(now: number): Promise<number> {
      const { changes } = await db.run(
        `UPDATE decision SET status = 'pending_review', updated_at = ?
         WHERE status = 'active'
           AND EXISTS (
             SELECT 1 FROM blind_review r
             WHERE r.decision_id = decision.id AND r.recorded_at IS NULL AND r.scheduled_for <= ?
           )`,
        [now, now],
      );
      return changes;
    },
    /**
     * D6 de `blind-review-record`: pasa a `reviewed` una Decisión en curso (`active`/`pending_review`)
     * cuya Revisión ya está registrada (guardas en el `WHERE`), con `updated_at` del Clock. Devuelve
     * `false` si no cambió ninguna fila. Solo lo llama `recordBlindReview` dentro de su transacción.
     */
    async markReviewed(id: number): Promise<boolean> {
      const { changes } = await db.run(
        `UPDATE decision SET status = 'reviewed', updated_at = ?
         WHERE id = ? AND status IN ('active', 'pending_review')
           AND EXISTS (SELECT 1 FROM blind_review r WHERE r.decision_id = decision.id AND r.recorded_at IS NOT NULL)`,
        [clock.now().getTime(), id],
      );
      return changes > 0;
    },
    /** Borra la Decisión y, en cascada, sus Supuestos (con historial) y su Revisión a Ciegas. */
    async delete(id: number): Promise<boolean> {
      const { changes } = await db.run('DELETE FROM decision WHERE id = ?', [id]);
      return changes > 0;
    },
  };
}

export type DecisionRepository = ReturnType<typeof createDecisionRepository>;
