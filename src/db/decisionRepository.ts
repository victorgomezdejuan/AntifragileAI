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
  // v10 (`canica-experiment-framing`); absent when reading a pre-v10 schema.
  experiment_learning?: string | null;
  experiment_cost_cap?: string | null;
  experiment_stop_rule?: string | null;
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
  experiment:
    row.experiment_learning != null && row.experiment_cost_cap != null && row.experiment_stop_rule != null
      ? {
          learning: row.experiment_learning,
          costCap: row.experiment_cost_cap,
          stopRule: row.experiment_stop_rule,
        }
      : null,
  sealedFacts: JSON.parse(row.sealed_facts_json),
  sealedEvaluation: JSON.parse(row.sealed_evaluation_json),
  engineVersion: row.engine_version,
  committedAt: row.committed_at,
  status: row.status,
  updatedAt: row.updated_at,
});

/**
 * Committed Decisions. No edit functions: the Sealed Reasoning is immutable
 * (also guaranteed by the `decision_sealed` trigger). The only `status` changes are
 * `markReverted` (`stale-reevaluation`), `markPendingReviewDue` and `markReviewed`
 * (`blind-review-record`) and `markArchived` (`decision-history`); they only touch
 * `status`/`updated_at` (outside the seal).
 */
export function createDecisionRepository(db: SqlDatabase, clock: Clock) {
  const getById = async (id: number): Promise<DecisionRecord | null> => {
    const row = await db.getFirst<DecisionRow>('SELECT * FROM decision WHERE id = ?', [id]);
    return row ? toRecord(row) : null;
  };

  return {
    async create(input: NewDecision): Promise<DecisionRecord> {
      const now = clock.now().getTime();
      // The Experiment columns (v10) are only listed when there is an Experiment: without one they
      // take their `NULL` default, so the same statement also seeds pre-v10 schemas (migration tests).
      // The shape (all three or none, Canica only) is enforced by `decision_experiment_shape`.
      const experiment = input.experiment ?? null;
      const experimentColumns = experiment
        ? ', experiment_learning, experiment_cost_cap, experiment_stop_rule'
        : '';
      const experimentPlaceholders = experiment ? ', ?, ?, ?' : '';
      const { lastInsertRowId } = await db.run(
        `INSERT INTO decision (
           dilemma_id, chosen_option_id, reversibility_class, success_criterion, initial_confidence,
           l_max, pre_mortem, containment_plan, barbell_safe, barbell_bet, sealed_facts_json,
           sealed_evaluation_json, engine_version, committed_at, status, updated_at${experimentColumns}
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${experimentPlaceholders})`,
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
          ...(experiment ? [experiment.learning, experiment.costCap, experiment.stopRule] : []),
        ],
      );
      return (await getById(lastInsertRowId))!;
    },
    getById,
    /** A Dilemma's Decision (at most one). */
    async getByDilemma(dilemmaId: number): Promise<DecisionRecord | null> {
      const row = await db.getFirst<DecisionRow>('SELECT * FROM decision WHERE dilemma_id = ?', [dilemmaId]);
      return row ? toRecord(row) : null;
    },
    /**
     * Decisions in any of the given statuses, from most recent to oldest
     * (`committed_at DESC, id DESC`). With no statuses it returns `[]` without querying.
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
     * Reverts a Decision (`status = 'reverted'`, `updated_at` from the Clock). Only if it is in progress
     * (`active`/`pending_review`) with no Actual Outcome recorded (`WHERE` clause): returns `false`
     * if no row changed. Only `revertDecision` calls it, inside its transaction (D6).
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
     * D4 of `blind-review-record`: moves to `pending_review` every `active` Decision whose Blind
     * Review is still unrecorded and already due (`scheduled_for <= now`), with `updated_at = now`. It
     * never touches `reverted` or other statuses. Returns the number of changed rows. Only
     * `promoteDueReviews` calls it; the status is informative (availability derives from `scheduled_for`).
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
     * D6 of `blind-review-record`: moves to `reviewed` an in-progress Decision (`active`/`pending_review`)
     * whose Review is already recorded (guards in the `WHERE`), with `updated_at` from the Clock. Returns
     * `false` if no row changed. Only `recordBlindReview` calls it, inside its transaction.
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
    /**
     * D3 of `decision-history`: archives a finished Decision (`status = 'archived'`, `updated_at` from
     * the Clock). Only from `reviewed`/`reverted` and only with its Review recorded **and revealed**
     * (guards in the `WHERE`): `markRevealed` excludes `archived`, so an unrevealed archived Decision
     * could never be revealed. `archived` is terminal. Returns `false` if no row changed. Only
     * `archiveDecision` (`src/history/archive.ts`) calls it, inside its transaction.
     */
    async markArchived(id: number): Promise<boolean> {
      const { changes } = await db.run(
        `UPDATE decision SET status = 'archived', updated_at = ?
         WHERE id = ? AND status IN ('reviewed', 'reverted')
           AND EXISTS (
             SELECT 1 FROM blind_review r
             WHERE r.decision_id = decision.id AND r.recorded_at IS NOT NULL AND r.revealed_at IS NOT NULL
           )`,
        [clock.now().getTime(), id],
      );
      return changes > 0;
    },
    /** Deletes the Decision and, by cascade, its Assumptions (with history) and its Blind Review. */
    async delete(id: number): Promise<boolean> {
      const { changes } = await db.run('DELETE FROM decision WHERE id = ?', [id]);
      return changes > 0;
    },
  };
}

export type DecisionRepository = ReturnType<typeof createDecisionRepository>;
