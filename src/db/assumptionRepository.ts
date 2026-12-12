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

/** Cambio de estado de un Supuesto (`assumption-checkin`, D4): estado anterior esperado y nuevo. */
export interface AssumptionStateChange {
  assumptionId: number;
  decisionId: number;
  from: AssumptionState;
  to: AssumptionState;
  source: AssumptionChangeSource;
  /** Instante del cambio (ms), del `Clock` del llamante; el mismo para todo un Check-in. */
  changedAt: number;
}

/**
 * Supuestos de una Decisión. Texto y peso son sellados (trigger `assumption_sealed`). El estado
 * solo cambia con `changeState` (`assumption-checkin`): `UPDATE` guardado por el estado anterior,
 * la Decisión en curso y sin Resultado Real, más su fila de historial (`assumption_change`,
 * append-only). El llamante lo envuelve en `withTransaction` (`saveCheckin`).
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
    /**
     * Cambia el estado de un Supuesto si sigue en `from`, pertenece a `decisionId` y la Decisión está
     * en curso (`active`/`pending_review`) sin Resultado Real registrado; solo entonces añade la fila
     * de historial. Devuelve `false` (sin escribir nada) si alguna guarda no se cumple. No valida la
     * transición: eso es de `isAllowedTransition` en `src/tracking`.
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
