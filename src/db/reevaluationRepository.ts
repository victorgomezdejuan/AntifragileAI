import type { Clock } from '@/lib/clock';

import type { NewReevaluation, ReevaluationAction, ReevaluationRecord } from './records';
import type { SqlDatabase } from './types';

interface ReevaluationRow {
  id: number;
  decision_id: number;
  action: ReevaluationAction;
  justification: string | null;
  dilemma_id: number | null;
  created_at: number;
}

const toRecord = (row: ReevaluationRow): ReevaluationRecord => ({
  id: row.id,
  decisionId: row.decision_id,
  action: row.action,
  justification: row.justification,
  dilemmaId: row.dilemma_id,
  createdAt: row.created_at,
});

/**
 * Registro de Reevaluaciones (`stale-reevaluation`, D1/D6; tabla `reevaluation`, v5). Append-only
 * (trigger `reevaluation_append_only`): no hay funciones de edición. Solo escriben
 * `maintainDecision`/`revertDecision`/`reopenDecision` (`src/tracking/reevaluation.ts`) dentro de su
 * transacción. `_clock` mantiene la firma común: el instante lo fija el llamante.
 */
export function createReevaluationRepository(db: SqlDatabase, _clock: Clock) {
  return {
    /**
     * Inserta una Reevaluación solo si la Decisión sigue Stale y en curso (D2): `active`/
     * `pending_review`, sin Resultado Real y con algún Supuesto Clave Roto, todo en el propio
     * `INSERT … SELECT … WHERE`. Devuelve si escribió. Un `reopen` exige `dilemmaId` (el CHECK no lo
     * impone porque el borrado de un vinculado descartado lo anula después).
     */
    async insert(input: NewReevaluation): Promise<boolean> {
      if (input.action === 'reopen' && input.dilemmaId === null) {
        throw new Error('reevaluation_reopen_requires_dilemma');
      }
      const { changes } = await db.run(
        `INSERT INTO reevaluation (decision_id, action, justification, dilemma_id, created_at)
         SELECT ?, ?, ?, ?, ?
         WHERE EXISTS (SELECT 1 FROM decision d WHERE d.id = ? AND d.status IN ('active', 'pending_review'))
           AND NOT EXISTS (SELECT 1 FROM blind_review r WHERE r.decision_id = ? AND r.recorded_at IS NOT NULL)
           AND EXISTS (
             SELECT 1 FROM assumption a WHERE a.decision_id = ? AND a.weight = 'key' AND a.state = 'broken'
           )`,
        [
          input.decisionId,
          input.action,
          input.justification,
          input.dilemmaId,
          input.createdAt,
          input.decisionId,
          input.decisionId,
          input.decisionId,
        ],
      );
      return changes === 1;
    },
    /** Última acción no terminal (`maintain`/`reopen`) registrada, o `null` si no hubo ninguna. */
    async lastAction(decisionId: number): Promise<'maintain' | 'reopen' | null> {
      const row = await db.getFirst<{ action: 'maintain' | 'reopen' }>(
        `SELECT action FROM reevaluation WHERE decision_id = ? AND action IN ('maintain', 'reopen')
         ORDER BY created_at DESC, id DESC LIMIT 1`,
        [decisionId],
      );
      return row?.action ?? null;
    },
    /** Reevaluaciones de la Decisión en orden cronológico. */
    async listByDecision(decisionId: number): Promise<ReevaluationRecord[]> {
      const rows = await db.getAll<ReevaluationRow>(
        'SELECT * FROM reevaluation WHERE decision_id = ? ORDER BY created_at, id',
        [decisionId],
      );
      return rows.map(toRecord);
    },
  };
}

export type ReevaluationRepository = ReturnType<typeof createReevaluationRepository>;
