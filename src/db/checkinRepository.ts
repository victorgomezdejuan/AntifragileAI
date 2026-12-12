import type { Clock } from '@/lib/clock';

import type { CheckinRecord, NewCheckin } from './records';
import type { SqlDatabase } from './types';

interface CheckinRow {
  id: number;
  decision_id: number;
  completed_at: number;
  changed_count: number;
}

const toRecord = (row: CheckinRow): CheckinRecord => ({
  id: row.id,
  decisionId: row.decision_id,
  completedAt: row.completed_at,
  changedCount: row.changed_count,
});

/**
 * Registro de Check-ins completados (`checkin-reminders`, D1; tabla `checkin`, v4). Append-only
 * (trigger `checkin_append_only`): no hay funciones de edición. Solo escribe `saveCheckin` /
 * `recordUnchangedCheckin` (`src/tracking/checkin.ts`) dentro de su transacción. `_clock` mantiene
 * la firma común: el instante lo fija el llamante para compartirlo con `assumption_change`.
 */
export function createCheckinRepository(db: SqlDatabase, _clock: Clock) {
  return {
    /**
     * Inserta un Check-in solo si la Decisión está en curso (`active`/`pending_review`) y sin
     * Resultado Real registrado (guarda en el propio `INSERT … SELECT … WHERE`). Devuelve si escribió.
     */
    async insert(input: NewCheckin): Promise<boolean> {
      const { changes } = await db.run(
        `INSERT INTO checkin (decision_id, completed_at, changed_count)
         SELECT ?, ?, ?
         WHERE EXISTS (SELECT 1 FROM decision d WHERE d.id = ? AND d.status IN ('active', 'pending_review'))
           AND NOT EXISTS (SELECT 1 FROM blind_review r WHERE r.decision_id = ? AND r.recorded_at IS NOT NULL)`,
        [input.decisionId, input.completedAt, input.changedCount, input.decisionId, input.decisionId],
      );
      return changes === 1;
    },
    /** Instante del último Check-in de la Decisión, o `null` si no hubo ninguno. */
    async lastCompletedAt(decisionId: number): Promise<number | null> {
      const row = await db.getFirst<{ last: number | null }>(
        'SELECT MAX(completed_at) AS last FROM checkin WHERE decision_id = ?',
        [decisionId],
      );
      return row?.last ?? null;
    },
    /** Check-ins de la Decisión en orden cronológico. */
    async listByDecision(decisionId: number): Promise<CheckinRecord[]> {
      const rows = await db.getAll<CheckinRow>(
        'SELECT * FROM checkin WHERE decision_id = ? ORDER BY completed_at, id',
        [decisionId],
      );
      return rows.map(toRecord);
    },
  };
}

export type CheckinRepository = ReturnType<typeof createCheckinRepository>;
