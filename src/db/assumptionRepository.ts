import type { Clock } from '@/lib/clock';

import type {
  AssumptionChangeRecord,
  AssumptionChangeSource,
  AssumptionRecord,
  AssumptionState,
  AssumptionWeight,
  NewAssumption,
} from './records';
import type { SqlDatabase } from './types';

interface AssumptionRow {
  id: number;
  decision_id: number;
  position: number;
  text: string;
  weight: AssumptionWeight;
  state: AssumptionState;
  created_at: number;
  updated_at: number;
}

interface AssumptionChangeRow {
  id: number;
  assumption_id: number;
  from_state: AssumptionState;
  to_state: AssumptionState;
  source: AssumptionChangeSource;
  changed_at: number;
}

const toRecord = (row: AssumptionRow): AssumptionRecord => ({
  id: row.id,
  decisionId: row.decision_id,
  position: row.position,
  text: row.text,
  weight: row.weight,
  state: row.state,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toChangeRecord = (row: AssumptionChangeRow): AssumptionChangeRecord => ({
  id: row.id,
  assumptionId: row.assumption_id,
  fromState: row.from_state,
  toState: row.to_state,
  source: row.source,
  changedAt: row.changed_at,
});

/** State change of an Assumption (`assumption-checkin`, D4): expected previous state and new one. */
export interface AssumptionStateChange {
  assumptionId: number;
  decisionId: number;
  from: AssumptionState;
  to: AssumptionState;
  source: AssumptionChangeSource;
  /** Instant of the change (ms), from the caller's `Clock`; the same for a whole Check-in. */
  changedAt: number;
}

/**
 * Assumptions of a Decision. Text and weight are sealed (trigger `assumption_sealed`). The state
 * only changes through `changeState` (`assumption-checkin`): an `UPDATE` guarded by the previous state,
 * the Decision being in progress and without an Actual Outcome, plus its history row (`assumption_change`,
 * append-only). The caller wraps it in `withTransaction` (`saveCheckin`).
 */
export function createAssumptionRepository(db: SqlDatabase, clock: Clock) {
  const getById = async (id: number): Promise<AssumptionRecord | null> => {
    const row = await db.getFirst<AssumptionRow>('SELECT * FROM assumption WHERE id = ?', [id]);
    return row ? toRecord(row) : null;
  };

  return {
    async create(input: NewAssumption): Promise<AssumptionRecord> {
      const now = clock.now().getTime();
      const { lastInsertRowId } = await db.run(
        `INSERT INTO assumption (decision_id, position, text, weight, state, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [input.decisionId, input.position, input.text, input.weight, input.state ?? 'intact', now, now],
      );
      return (await getById(lastInsertRowId))!;
    },
    getById,
    async listByDecision(decisionId: number): Promise<AssumptionRecord[]> {
      const rows = await db.getAll<AssumptionRow>(
        'SELECT * FROM assumption WHERE decision_id = ? ORDER BY position',
        [decisionId],
      );
      return rows.map(toRecord);
    },
    /** State change history of an Assumption, in chronological order. */
    async listChangesByAssumption(assumptionId: number): Promise<AssumptionChangeRecord[]> {
      const rows = await db.getAll<AssumptionChangeRow>(
        'SELECT * FROM assumption_change WHERE assumption_id = ? ORDER BY changed_at, id',
        [assumptionId],
      );
      return rows.map(toChangeRecord);
    },
    /**
     * Changes an Assumption's state if it is still `from`, belongs to `decisionId` and the Decision is
     * in progress (`active`/`pending_review`) with no Actual Outcome recorded; only then does it add the
     * history row. Returns `false` (writing nothing) if any guard fails. It does not validate the
     * transition: that belongs to `isAllowedTransition` in `src/tracking`.
     */
    async changeState(change: AssumptionStateChange): Promise<boolean> {
      const { changes } = await db.run(
        `UPDATE assumption SET state = ?, updated_at = ?
         WHERE id = ? AND decision_id = ? AND state = ?
           AND EXISTS (SELECT 1 FROM decision d WHERE d.id = ? AND d.status IN ('active', 'pending_review'))
           AND NOT EXISTS (SELECT 1 FROM blind_review r WHERE r.decision_id = ? AND r.recorded_at IS NOT NULL)`,
        [
          change.to,
          change.changedAt,
          change.assumptionId,
          change.decisionId,
          change.from,
          change.decisionId,
          change.decisionId,
        ],
      );
      if (changes !== 1) return false;
      await db.run(
        'INSERT INTO assumption_change (assumption_id, from_state, to_state, source, changed_at) VALUES (?, ?, ?, ?, ?)',
        [change.assumptionId, change.from, change.to, change.source, change.changedAt],
      );
      return true;
    },
    async delete(id: number): Promise<boolean> {
      const { changes } = await db.run('DELETE FROM assumption WHERE id = ?', [id]);
      return changes > 0;
    },
  };
}

export type AssumptionRepository = ReturnType<typeof createAssumptionRepository>;
