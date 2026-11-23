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

/**
 * Supuestos de una Decisión. Texto y peso son sellados (trigger `assumption_sealed`); el cambio
 * de estado y su historial los añadirá `assumption-checkin`. Aquí solo se lee el historial.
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
    /** Historial de cambios de estado de un Supuesto, en orden cronológico. */
    async listChangesByAssumption(assumptionId: number): Promise<AssumptionChangeRecord[]> {
      const rows = await db.getAll<AssumptionChangeRow>(
        'SELECT * FROM assumption_change WHERE assumption_id = ? ORDER BY changed_at, id',
        [assumptionId],
      );
      return rows.map(toChangeRecord);
    },
    async delete(id: number): Promise<boolean> {
      const { changes } = await db.run('DELETE FROM assumption WHERE id = ?', [id]);
      return changes > 0;
    },
  };
}

export type AssumptionRepository = ReturnType<typeof createAssumptionRepository>;
